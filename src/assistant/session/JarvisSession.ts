import {toJS} from 'mobx';

import {asrStore, modelStore, voiceModeStore} from '../../store';
import {isMicGranted} from '../../utils/asrMicPermission';
import {
  getApps,
  runAndroidAction,
  type ActionReport,
} from '../core/AndroidActions';
import {cleanOrder, parseFastCommand, parseNextStep} from '../core/commands';
import {findHabit, forget, learn, parseHabits} from '../core/habits';
import {Notebook} from '../core/notebook';
import {factsOf} from '../core/profile';
import type {AndroidAction} from '../core/protocol';
import {parseYesNo} from '../core/sensitive';
import {AssistantBridge, type IslandState} from '../native/AssistantBridge';
import {matchRecipe, recipeAction, type RecipeCall} from '../recipes/recipes';
import {runRecipe, type RecipeOutcome} from '../recipes/runRecipe';
import {splitTasks} from '../recipes/tasks';
import {jarvisRuntime} from '../runtime';
import {jarvisSettings} from '../settings/jarvisSettings';

import {runJarvisAgent, type HabitBook} from './agent';
import {loadExchanges, saveExchange, startNewChat, trimExchanges} from './chat';
import {listen, type Listening} from './microphone';
import {
  ensureModel,
  ensureRecognizer,
  JarvisError,
  loadVoiceReady,
  releaseIfUnwanted,
} from './models';
import {lastHeard, transcribe} from './recognizer';
import {describeCost} from './cost';
import {
  closeStrong,
  forgetStrongFailure,
  hasStrong,
  openStrong,
} from './strong';
import type {Exchange} from './talk';
import type {StepCost} from './turn';
import {Narrator} from './narrator';
import {openSpeaker, type Speaker} from './voice';

const FIRST_WAIT_MS = 8000;
const FOLLOW_UP_WAIT_MS = 6000;
const CONFIRM_WAIT_MS = 7000;
const ANSWER_WAIT_MS = 10_000;
/** After this long the notes of a task no longer help the next one. */
const DRAFT_MS = 30 * 60_000;
/** A model already in memory is ready well before this. */
const LOADED_MS = 400;
const SLOW_THOUGHT_S = 4;
/** Then it also says that it is still at it, once. */
const VERY_SLOW_S = 9;
const MAX_LOG = 160;
/** After this long an unanswered question is forgotten. */
const PENDING_MS = 2 * 60_000;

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
    case 'segurar':
      return `Segurando ${action.alvo}`;
    case 'passar':
      return 'Passando para o lado';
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
    case 'ler_pagina':
      return 'Lendo a página';
    case 'sistema':
      return 'Ajustando o celular';
  }
};

const strongState = (): string => {
  const {strongModelId, strongProblem} = jarvisSettings;
  const model = modelStore.availableModels.find(({id}) => id === strongModelId);
  return model
    ? strongProblem || model.name
    : 'nenhum escolhido (Pensar e lembrar › Modelo poderoso)';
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
  /** An order is being done on the screen, and can be corrected halfway. */
  private onScreen = false;
  /** Speaks beside the work; every other voice waits for it. */
  private readonly narrator = new Narrator();
  /** Ends the running reply without ending the session. */
  private stopTurn: (() => void) | null = null;
  private onSpeechCancelled: (() => void) | null = null;
  private history: Exchange[] = [];
  private lastTurnAt = 0;
  private readonly notes = new Notebook(
    () => jarvisSettings.keptNotes,
    page => jarvisSettings.setKeptNotes(page),
    () => jarvisSettings.unfinishedJob,
    job => jarvisSettings.setUnfinishedJob(job),
    () => jarvisSettings.profile,
    profile => jarvisSettings.setProfile(profile),
  );
  private readonly habits: HabitBook = {
    get all() {
      return parseHabits(jarvisSettings.habits);
    },
    learn: habit =>
      jarvisSettings.setHabits(JSON.stringify(learn(this.habits.all, habit))),
    forget: habit =>
      jarvisSettings.setHabits(JSON.stringify(forget(this.habits.all, habit))),
  };
  /** A recipe that waits for one field, and the tasks left after it. */
  private pending: {
    call: RecipeCall;
    field: string;
    tries: number;
    rest: string[];
  } | null = null;
  private hearingMs = 0;
  /** Time spent waiting for the person's yes or no. */
  private confirmMs = 0;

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
        if (!this.onScreen) {
          this.cancel();
          return;
        }
        // Stops where it is and listens: "não, o outro botão".
        this.narrator.stop();
        this.interrupted = true;
        this.stopTurn?.();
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
    this.narrator.stop();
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
      await this.narrator.quiet();
      jarvisRuntime.sessionActive = false;
      if (jarvisRuntime.keepLoaded) {
        // Loading it again at every tap would be the longest wait of all.
        forgetStrongFailure();
      } else {
        await closeStrong();
      }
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
    if (Date.now() - this.lastTurnAt > PENDING_MS) {
      this.pending = null;
    }
    if (Date.now() - this.lastTurnAt > DRAFT_MS) {
      this.notes.clearDraft();
    }
    // Read each time: the person may have typed in the chat meanwhile.
    const remembered = loadExchanges()
      .then(history => {
        this.history = history;
      })
      .catch(error => console.warn('[jarvis] chat not read:', error));
    let waitMs = FIRST_WAIT_MS;
    // The mic opens now; the models load while the person talks.
    while (!this.abort.signal.aborted) {
      const pcm = this.hear(waitMs, 'listening', 'Pode falar');
      const recognizer = inBackground(ensureRecognizer());
      const model = inBackground(
        remembered.then(() => ensureModel(this.history)),
      );
      const voice = inBackground(loadVoiceReady());
      const utterance = await pcm;
      if (!utterance || this.abort.signal.aborted) {
        return;
      }
      this.phase = 'working';
      this.island('processing', 'Entendendo');
      const tier = await recognizer;
      const startedAt = Date.now();
      const heard = await transcribe(utterance, tier);
      this.hearingMs = Date.now() - startedAt;
      if (this.abort.signal.aborted) {
        return;
      }
      if (!heard) {
        this.island('error', 'Não entendi. Toque e fale de novo.');
        await pause(1500);
        return;
      }
      await remembered;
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
    // It must not hear itself.
    await this.narrator.quiet();
    const isConfirm = state === 'confirm';
    this.phase = isConfirm ? 'confirming' : 'listening';
    // What is said before the microphone opens is lost, so it is not told to
    // speak until then.
    this.island(state, isConfirm ? title : 'Um instante', detail);
    this.listening = listen({
      signal: this.abort.signal,
      waitMs,
      quick: isConfirm,
      onReady: isConfirm ? undefined : () => this.island(state, title, detail),
      onLevel: level => AssistantBridge.setLevel(level),
    });
    try {
      return await this.listening.done;
    } finally {
      this.listening = null;
    }
  }

  /** The last answer, or null when the session should end here. */
  private async respond(
    heard: string,
    model: Promise<void>,
    voice: VoiceLoad,
  ): Promise<string | null> {
    const apps = await getApps().catch(() => []);
    const command = parseFastCommand(heard, apps);
    if (command?.kind === 'stop') {
      this.pending = null;
      this.notes.saveJob(null);
      return null;
    }
    if (command?.kind === 'forget') {
      this.pending = null;
      this.history = [];
      this.notes.clearDraft();
      this.notes.saveJob(null);
      await startNewChat();
      await this.say('Pronto, conversa nova.', voice);
      return '';
    }

    const waiting = this.pending;
    this.pending = null;
    let answer: string | null = null;
    let tasks: string[];
    if (waiting) {
      tasks = waiting.rest;
      const call = {
        recipe: waiting.call.recipe,
        values: {...waiting.call.values, [waiting.field]: cleanOrder(heard)},
      };
      answer = await this.doRecipe(
        heard,
        call,
        model,
        voice,
        tasks,
        waiting.tries + 1,
      );
      if (answer === null || this.pending) {
        return answer;
      }
    } else {
      tasks = splitTasks(cleanOrder(heard), part => {
        const known = parseFastCommand(part, apps);
        return (
          (known !== null && known.kind !== 'stop') ||
          matchRecipe(cleanOrder(part)) !== null
        );
      });
    }
    // The list lives here, not in the model: it only ever sees one task.
    for (let i = 0; i < tasks.length; i++) {
      const rest = tasks.slice(i + 1);
      const task = waiting || tasks.length > 1 ? tasks[i]! : heard;
      answer = await this.doTask(task, model, voice, rest);
      if (answer === null || this.pending || this.interrupted) {
        return answer;
      }
    }
    return answer;
  }

  private async doTask(
    heard: string,
    model: Promise<void>,
    voice: VoiceLoad,
    rest: string[],
  ): Promise<string | null> {
    if (findHabit(heard, this.habits.all)) {
      // The whole way is known, its first step included.
      return this.think(heard, model, voice, rest);
    }
    const apps = await getApps().catch(() => []);
    let command = parseFastCommand(heard, apps);
    if (!command) {
      const call = matchRecipe(cleanOrder(heard));
      if (call) {
        return this.doRecipe(heard, call, model, voice, rest);
      }
    }
    const action =
      command?.kind === 'act' ? `fazer ${cleanOrder(heard)}` : undefined;
    if (command?.kind === 'keep') {
      this.notes.keep(command.text);
      command = {kind: 'say', text: 'Anotado.'};
    } else if (command?.kind === 'notes') {
      const kept = [...factsOf(this.notes.profile), ...this.notes.kept];
      command = {
        kind: 'say',
        text: kept.length
          ? `Tenho anotado: ${kept.join('. ')}.`
          : 'Não tenho nada anotado.',
      };
    }
    if (command?.kind === 'say') {
      await this.say(command.text, voice);
      return this.remember(heard, command.text);
    }

    let progress: ActionReport | undefined;
    const already: AndroidAction[] = [];
    while (command?.kind === 'act') {
      const last = !command.rest;
      this.island('acting', command.done.replace(/\.$/, ''), heard);
      const report = await runAndroidAction(
        command.action,
        question => this.confirm(question, voice),
        !last,
      );
      if (this.abort.signal.aborted) {
        return null;
      }
      if (report.ok && last) {
        this.island('done', command.done);
        await this.say(command.done, voice);
        return this.remember(heard, command.done, action);
      }
      already.push(command.action);
      progress = {
        ...report,
        message: [progress?.message, report.message].filter(Boolean).join(' '),
      };
      // What failed or is not clear is a harder task: the model takes it from
      // here, already knowing what happened.
      command = report.ok ? parseNextStep(command.rest!, apps) : null;
    }
    return this.think(heard, model, voice, rest, progress, already);
  }

  /** A question the recipe needs answered becomes `pending`. */
  private async perform(
    call: RecipeCall,
    voice: VoiceLoad,
    rest: string[],
    tries = 0,
  ): Promise<RecipeOutcome> {
    const outcome = await runRecipe(
      call,
      question => this.confirm(question, voice),
      this.abort.signal,
      title => {
        this.island('acting', title, call.recipe.descricao);
        this.tell(`${title}.`);
      },
    );
    if (outcome.kind !== 'ask') {
      return outcome;
    }
    if (tries >= 3) {
      return {kind: 'stopped', text: 'Não consegui entender. Deixei para lá.'};
    }
    this.pending = {
      call,
      field: outcome.field,
      tries,
      rest,
    };
    return outcome;
  }

  private async doRecipe(
    heard: string,
    call: RecipeCall,
    model: Promise<void>,
    voice: VoiceLoad,
    rest: string[],
    tries = 0,
  ): Promise<string | null> {
    this.island('acting', 'Preparando', heard);
    this.narrator.use(voice);
    const outcome = await this.perform(call, voice, rest, tries);
    if (this.abort.signal.aborted) {
      return null;
    }
    if (outcome.kind === 'failed') {
      return this.think(heard, model, voice, rest, outcome.report);
    }
    if (outcome.text) {
      await this.say(outcome.text, voice);
    } else {
      this.island('done', 'Pronto');
    }
    return this.remember(heard, outcome.text || 'Feito.', recipeAction(call));
  }

  /** What only the model can work out. */
  private async think(
    heard: string,
    model: Promise<void>,
    voice: VoiceLoad,
    rest: string[],
    progress?: ActionReport,
    already: AndroidAction[] = [],
  ): Promise<string | null> {
    // Loading and thinking look the same from outside, but are not.
    const ready = await Promise.race([
      model.then(() => true),
      pause(LOADED_MS).then(() => false),
    ]);
    if (!ready) {
      this.island('preparing', 'Carregando o modelo', heard);
      await model;
    }
    this.island('thinking', 'Pensando', heard);
    if (this.abort.signal.aborted) {
      return null;
    }
    const lease = await modelStore.acquireGeneration();
    if (!lease) {
      throw new JarvisError('O modelo não está carregado.');
    }
    this.narrator.use(voice);
    const speech = this.openSpeech(voice);
    const onAbort = () => lease.abort();
    this.abort.signal.addEventListener('abort', onAbort);
    this.stopTurn = onAbort;
    const steps: StepCost[] = [];
    let stage = heard;
    this.confirmMs = 0;
    const log: string[] = [
      hasStrong()
        ? 'Modelos: o poderoso escolhe, o rápido fala.'
        : 'Modelos: só o rápido. Ele escolhe e fala.',
      `Ouvi (${lastHeard.tier}): ${lastHeard.raw}`,
      ...(lastHeard.raw === heard ? [] : [`Pedido: ${heard}`]),
    ];
    // A long thought must not look like a frozen one.
    let thinkingSince: number | null = Date.now();
    let saidSlow = false;
    const clock = setInterval(() => {
      const waited = Math.round((Date.now() - (thinkingSince ?? 0)) / 1000);
      if (thinkingSince !== null && waited >= SLOW_THOUGHT_S) {
        this.island('thinking', `Pensando há ${waited} s`, stage);
        if (waited >= VERY_SLOW_S && this.onScreen && !saidSlow) {
          saidSlow = true;
          this.tell('Ainda estou olhando a tela.');
        }
      }
    }, 1000);
    try {
      const {answer, action} = await runJarvisAgent({
        engine: lease.engine,
        signal: lease.signal,
        task: heard,
        progress,
        already,
        strong: hasStrong() ? openStrong : undefined,
        habits: this.habits,
        history: this.history,
        contextTokens:
          modelStore.activeContextSettings?.n_ctx ??
          modelStore.contextInitParams.n_ctx,
        stop: toJS(modelStore.activeModel?.stopWords),
        confirm: question => this.confirm(question, voice, heard),
        askPerson: async question => {
          thinkingSince = null;
          const reply = await this.askPerson(question, voice);
          this.island('thinking', 'Pensando', stage);
          return reply;
        },
        onAnswer: delta => {
          thinkingSince = null;
          speech.say(delta);
        },
        onAction: step => {
          thinkingSince = null;
          this.island('acting', describeAction(step), stage);
        },
        onSay: text => this.tell(text),
        onLog: line => log.push(line),
        onThink: () => {
          thinkingSince = Date.now();
        },
        web: !jarvisSettings.offline,
        onSearch: query => {
          thinkingSince = null;
          this.island('acting', `Pesquisando: ${query}`, stage);
          this.tell(`Pesquisando ${query}.`);
        },
        onTurn: turn => {
          this.onScreen = true;
          stage = turn > 1 ? `Passo ${turn}: ${heard}` : heard;
          this.island('thinking', 'Olhando a tela', stage);
        },
        onStep: cost => steps.push(cost),
        notes: this.notes,
        runRecipe: call => this.perform(call, voice, rest),
      });
      if (this.abort.signal.aborted) {
        await speech.cancel();
        return null;
      }
      await speech.finish();
      return this.remember(
        heard,
        answer || (this.interrupted ? 'Parei no meio.' : 'Feito.'),
        action,
      );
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
      clearInterval(clock);
      if (steps.length > 0) {
        jarvisSettings.setLastLog(log.slice(0, MAX_LOG).join('\n'));
        jarvisSettings.setLastCost(
          [
            describeCost(this.hearingMs, steps, this.confirmMs),
            // Which chip ran it says most about the speed.
            `Rápido: ${modelStore.activeModel?.name ?? 'Modelo'}, em ${
              modelStore.contextInitParams.devices?.join('+') ?? 'automático'
            }`,
            `Poderoso: ${strongState()}`,
          ].join('\n'),
        );
      }
      this.stopTurn = null;
      this.onScreen = false;
      this.abort.signal.removeEventListener('abort', onAbort);
      lease.end();
    }
  }

  /** Said beside the work, when there is a voice and nobody else speaks. */
  private tell(text: string | null): void {
    if (text && jarvisSettings.narrates && !this.abort.signal.aborted) {
      this.narrator.say(text);
    }
  }

  private remember(user: string, answer: string, action?: string): string {
    const exchange: Exchange = {user, answer, ...(action ? {action} : {})};
    this.history = trimExchanges([...this.history, exchange]);
    saveExchange(exchange);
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
      await this.narrator.quiet();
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

  /** Asks aloud and waits for the answer; null when none came. */
  private async askPerson(
    question: string,
    voice: VoiceLoad,
  ): Promise<string | null> {
    const askedAt = Date.now();
    try {
      this.phase = 'confirming';
      this.island('speaking', question);
      const chosen = await voice.catch(() => null);
      await this.narrator.quiet();
      if (chosen && !this.abort.signal.aborted) {
        const speaker = openSpeaker(chosen, () => {});
        this.speaker = speaker;
        // A tap on the bubble skips the question and opens the microphone.
        const skipped = new Promise<void>(resolve => {
          this.answerConfirm = () => {
            speaker.cancel().catch(() => {});
            resolve();
          };
        });
        speaker.say(question);
        await Promise.race([speaker.finish().catch(() => {}), skipped]);
        this.speaker = null;
        this.answerConfirm = null;
      }
      if (this.abort.signal.aborted) {
        return null;
      }
      const pcm = await this.hear(ANSWER_WAIT_MS, 'listening', question);
      if (!pcm || this.abort.signal.aborted) {
        return null;
      }
      this.phase = 'working';
      return (await transcribe(pcm, await ensureRecognizer())) || null;
    } finally {
      this.confirmMs += Date.now() - askedAt;
      this.answerConfirm = null;
      this.phase = 'working';
    }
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
    const askedAt = Date.now();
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
        await this.narrator.quiet();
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
      this.confirmMs += Date.now() - askedAt;
      this.answerConfirm = null;
      this.phase = 'working';
    }
  }
}

export const jarvisSession = new JarvisSession();
