import {toJS} from 'mobx';

import {asrStore, modelStore, voiceModeStore} from '../../store';
import {isMicGranted} from '../../utils/asrMicPermission';
import {
  getApps,
  runAndroidAction,
  type ActionReport,
} from '../core/AndroidActions';
import {parseFastCommand} from '../core/commands';
import type {AndroidAction} from '../core/protocol';
import {parseYesNo} from '../core/sensitive';
import {AssistantBridge, type IslandState} from '../native/AssistantBridge';
import {jarvisRuntime} from '../runtime';
import {jarvisSettings} from '../settings/jarvisSettings';

import {runJarvisAgent, type Exchange} from './agent';
import {listen, type Listening} from './microphone';
import {
  ensureModel,
  ensureRecognizer,
  JarvisError,
  loadVoiceReady,
  releaseIfUnwanted,
} from './models';
import {transcribe} from './recognizer';
import {openSpeaker, type Speaker} from './voice';

const FIRST_WAIT_MS = 8000;
const FOLLOW_UP_WAIT_MS = 6000;
const CONFIRM_WAIT_MS = 7000;
/** A later tap starts a new subject. */
const MEMORY_MS = 5 * 60_000;
const MEMORY_TURNS = 4;

const describeAction = (action: AndroidAction): string => {
  switch (action.acao) {
    case 'abrir_app':
      return `Abrindo ${action.app}`;
    case 'abrir_site':
      return 'Abrindo site';
    case 'tocar':
      return /^\d+$/.test(action.alvo)
        ? 'Tocando na tela'
        : `Tocando em ${action.alvo}`;
    case 'digitar':
      return `Digitando: ${action.texto}`;
    case 'enter':
      return 'Confirmando';
    case 'rolar':
      return 'Rolando a tela';
    case 'voltar':
      return 'Voltando';
    case 'inicio':
      return 'Indo para o início';
    case 'ler_tela':
      return 'Lendo a tela';
    case 'sistema':
      return 'Ajustando o celular';
  }
};

/** Mark a promise as observed; whoever needs it awaits it later. */
const inBackground = <T>(promise: Promise<T>): Promise<T> => {
  promise.catch(() => {});
  return promise;
};

type VoiceLoad = ReturnType<typeof loadVoiceReady>;

const pause = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

type Phase = 'idle' | 'listening' | 'working' | 'speaking' | 'confirming';

/**
 * One tap on the bubble: listen, understand, act, answer. It runs in a
 * headless task and touches no screen, so PocketPal may be closed.
 */
export class JarvisSession {
  private running: Promise<void> | null = null;
  private abort = new AbortController();
  private phase: Phase = 'idle';
  private listening: Listening | null = null;
  private speaker: Speaker | null = null;
  private answerConfirm: ((yes: boolean) => void) | null = null;
  /** Set when the bubble cut the answer short; the loop then listens again. */
  private interrupted = false;
  /** Ends the running reply without ending the session. */
  private stopTurn: (() => void) | null = null;
  private onSpeechCancelled: (() => void) | null = null;
  private history: Exchange[] = [];
  private lastTurnAt = 0;

  /** Resolves when the session ends. A second call joins the first. */
  start(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** The bubble was tapped during the session. */
  tap(): void {
    switch (this.phase) {
      case 'listening':
        if (!this.listening?.finish()) {
          this.cancel();
        }
        return;
      case 'speaking':
        // Stops the voice; the loop then listens again.
        this.phase = 'working';
        this.interrupted = true;
        this.stopTurn?.();
        this.silence();
        return;
      case 'confirming':
        this.answerConfirm?.(false);
        return;
      case 'working':
        this.cancel();
        return;
      case 'idle':
        return;
    }
  }

  button(name: 'yes' | 'no' | 'cancel'): void {
    if (name === 'cancel') {
      this.cancel();
    } else {
      this.answerConfirm?.(name === 'yes');
    }
  }

  cancel(): void {
    this.abort.abort();
    this.answerConfirm?.(false);
    this.silence();
  }

  private silence(): void {
    this.speaker?.cancel().catch(() => {});
    this.onSpeechCancelled?.();
  }

  private island(state: IslandState, title: string, detail = ''): void {
    if (!this.abort.signal.aborted) {
      AssistantBridge.setIsland(state, title, detail);
    }
  }

  private async run(): Promise<void> {
    this.abort = new AbortController();
    this.interrupted = false;
    jarvisRuntime.sessionActive = true;
    const taps = AssistantBridge.onBubbleTap(() => this.tap());
    const buttons = AssistantBridge.onIslandButton(name => this.button(name));
    try {
      await this.checkCanListen();
      await this.converse();
      AssistantBridge.setIsland('idle', '');
    } catch (error) {
      console.warn('[jarvis] session failed:', error);
      const text =
        error instanceof JarvisError ? error.message : 'Algo deu errado.';
      const detail =
        error instanceof JarvisError || !(error instanceof Error)
          ? ''
          : error.message;
      AssistantBridge.setIsland('error', text, detail);
    } finally {
      taps.remove();
      buttons.remove();
      this.phase = 'idle';
      jarvisRuntime.sessionActive = false;
      await releaseIfUnwanted();
    }
  }

  private async checkCanListen(): Promise<void> {
    if (voiceModeStore.isOpen || asrStore.captureState === 'recording') {
      throw new JarvisError('O PocketPal já está usando o microfone.');
    }
    if (!(await isMicGranted())) {
      await AssistantBridge.openPocketPal().catch(() => {});
      throw new JarvisError(
        'Permita o microfone em Configurações › Jarvis, no PocketPal.',
      );
    }
    if (!(await AssistantBridge.prepareMicrophone())) {
      throw new JarvisError(
        'O Android segurou o microfone. Abra o PocketPal uma vez e tente de novo.',
      );
    }
  }

  private async converse(): Promise<void> {
    if (Date.now() - this.lastTurnAt > MEMORY_MS) {
      this.history = [];
    }
    let waitMs = FIRST_WAIT_MS;
    // The mic opens now; the models load while the person talks.
    while (!this.abort.signal.aborted) {
      const pcm = this.hear(waitMs, 'listening', 'Estou escutando');
      const recognizer = inBackground(ensureRecognizer());
      const model = inBackground(ensureModel());
      const voice = inBackground(loadVoiceReady());
      const utterance = await pcm;
      if (!utterance || this.abort.signal.aborted) {
        return;
      }
      this.phase = 'working';
      this.island('processing', 'Entendendo');
      const heard = await transcribe(utterance, await recognizer);
      if (this.abort.signal.aborted) {
        return;
      }
      if (!heard) {
        this.island('error', 'Não entendi. Toque e fale de novo.');
        await pause(1500);
        return;
      }
      const answer = await this.respond(heard, model, voice);
      this.lastTurnAt = Date.now();
      if (answer === null || this.abort.signal.aborted) {
        return;
      }
      const again =
        this.interrupted || jarvisSettings.continuous || /\?\s*$/.test(answer);
      if (!again) {
        return;
      }
      this.interrupted = false;
      waitMs = FOLLOW_UP_WAIT_MS;
    }
  }

  private async hear(
    waitMs: number,
    state: IslandState,
    title: string,
    detail = '',
  ): Promise<Uint8Array | null> {
    this.phase = state === 'confirm' ? 'confirming' : 'listening';
    this.island(state, title, detail);
    this.listening = listen({
      signal: this.abort.signal,
      waitMs,
      onLevel: level => AssistantBridge.setLevel(level),
    });
    try {
      return await this.listening.done;
    } finally {
      this.listening = null;
    }
  }

  /** The answer, or null when the session should end here. */
  private async respond(
    heard: string,
    model: Promise<void>,
    voice: VoiceLoad,
  ): Promise<string | null> {
    const apps = await getApps().catch(() => []);
    const command = parseFastCommand(heard, apps);
    if (command?.kind === 'stop') {
      return null;
    }
    if (command?.kind === 'say') {
      await this.say(command.text, voice);
      return this.remember(heard, command.text);
    }

    let progress: ActionReport | undefined;
    if (command?.kind === 'act') {
      this.island('acting', command.done.replace(/\.$/, ''), heard);
      const report = await runAndroidAction(command.action, question =>
        this.confirm(question, voice),
      );
      if (this.abort.signal.aborted) {
        return null;
      }
      if (report.ok && !command.rest) {
        this.island('done', command.done);
        await this.say(command.done, voice);
        return this.remember(heard, command.done);
      }
      if (report.ok) {
        progress = report;
      }
      // A command that failed is a harder task: the model takes it from here.
    }

    this.island('thinking', 'Pensando', heard);
    await model;
    if (this.abort.signal.aborted) {
      return null;
    }
    const lease = await modelStore.acquireGeneration();
    if (!lease) {
      throw new JarvisError('O modelo não está carregado.');
    }
    const speech = this.openSpeech(voice);
    const onAbort = () => lease.abort();
    this.abort.signal.addEventListener('abort', onAbort);
    this.stopTurn = onAbort;
    try {
      const {answer} = await runJarvisAgent({
        engine: lease.engine,
        signal: lease.signal,
        task: heard,
        progress,
        history: this.history,
        contextTokens:
          modelStore.activeContextSettings?.n_ctx ??
          modelStore.contextInitParams.n_ctx,
        stop: toJS(modelStore.activeModel?.stopWords),
        confirm: question => this.confirm(question, voice, heard),
        onAnswer: delta => speech.say(delta),
        onAction: action =>
          this.island('acting', describeAction(action), heard),
      });
      if (this.abort.signal.aborted) {
        await speech.cancel();
        return null;
      }
      await speech.finish();
      return this.remember(heard, answer);
    } catch (error) {
      await speech.cancel();
      if (this.interrupted) {
        return '';
      }
      if (this.abort.signal.aborted) {
        return null;
      }
      throw error;
    } finally {
      this.stopTurn = null;
      this.abort.signal.removeEventListener('abort', onAbort);
      lease.end();
    }
  }

  private remember(user: string, answer: string): string {
    this.history = [...this.history, {user, answer}].slice(-MEMORY_TURNS);
    return answer;
  }

  /** Shows text as it comes and speaks it; without a voice it is only shown. */
  private openSpeech(voice: VoiceLoad) {
    let text = '';
    let speaker: Speaker | null = null;
    let closed = false;
    let opening: Promise<void> | null = null;
    const waiting: string[] = [];
    const show = () =>
      this.phase === 'speaking'
        ? this.island('speaking', 'Falando', text)
        : this.island('thinking', 'Respondendo', text);
    const open = async () => {
      const chosen = await voice.catch(() => null);
      if (!chosen || closed) {
        return;
      }
      speaker = openSpeaker(chosen, () => {
        if (!closed) {
          this.phase = 'speaking';
          show();
        }
      });
      this.speaker = speaker;
      waiting.splice(0).forEach(part => speaker!.say(part));
    };
    const cancelled = new Promise<void>(resolve => {
      this.onSpeechCancelled = resolve;
    });
    return {
      say: (delta: string) => {
        if (!delta || closed) {
          return;
        }
        text += delta;
        show();
        if (speaker) {
          speaker.say(delta);
        } else {
          waiting.push(delta);
          opening ??= open();
        }
      },
      finish: async () => {
        await opening;
        if (speaker) {
          // A cancelled stream may never report its end.
          await Promise.race([speaker.finish(), cancelled]).catch(error => {
            console.warn('[jarvis] speech failed:', error);
          });
        } else if (text && !this.abort.signal.aborted) {
          this.island('done', text, 'Instale uma voz em português no Android.');
          await pause(4000);
        }
        closed = true;
        this.speaker = null;
      },
      cancel: async () => {
        closed = true;
        await speaker?.cancel().catch(() => {});
        this.speaker = null;
      },
    };
  }

  private async say(text: string, voice: VoiceLoad): Promise<void> {
    const speech = this.openSpeech(voice);
    speech.say(text);
    await speech.finish();
  }

  /**
   * Asks aloud and waits for a spoken yes or a tap on Sim. Silence, a tap on
   * the bubble or anything unclear twice is a no.
   */
  private async confirm(
    question: string,
    voice: VoiceLoad,
    detail = '',
  ): Promise<boolean> {
    let decided: boolean | null = null;
    const decision = new Promise<boolean>(resolve => {
      this.answerConfirm = yes => {
        decided ??= yes;
        this.listening?.stop();
        this.speaker?.cancel().catch(() => {});
        resolve(decided);
      };
    });
    try {
      for (let attempt = 0; attempt < 2 && decided === null; attempt++) {
        this.phase = 'confirming';
        this.island('confirm', question, detail);
        const chosen = await voice.catch(() => null);
        if (chosen && decided === null) {
          const speaker = openSpeaker(chosen, () => {});
          this.speaker = speaker;
          speaker.say(question);
          await Promise.race([speaker.finish().catch(() => {}), decision]);
          this.speaker = null;
        }
        if (decided !== null || this.abort.signal.aborted) {
          break;
        }
        const pcm = await Promise.race([
          this.hear(CONFIRM_WAIT_MS, 'confirm', question, detail),
          decision.then(() => null),
        ]);
        if (decided === null && pcm) {
          decided = parseYesNo(await transcribe(pcm, await ensureRecognizer()));
        } else if (decided === null) {
          break;
        }
      }
      return decided === true && !this.abort.signal.aborted;
    } finally {
      this.answerConfirm = null;
      this.phase = 'working';
    }
  }
}

export const jarvisSession = new JarvisSession();
