import type {SupertonicLanguage} from '@pocketpalai/react-native-speech';

import {getEngine, ttsRuntime} from '../../services/tts';
import type {StreamingHandle, Voice} from '../../services/tts';
import type {SupertonicEngine} from '../../services/tts';
import {hasVoiceFile} from '../../services/tts/voiceFiles';
import {ttsStore} from '../../store/TTSStore';
import {speakable} from '../core/protocol';
import {jarvisSettings} from '../settings/jarvisSettings';

const PORTUGUESE: SupertonicLanguage = 'pt';

const locale = (voice: Voice): string =>
  (voice.language ?? '').toLowerCase().replace(/_/g, '-');

/** Offline Brazilian voices first, then any other Portuguese one. */
export const rankPortugueseVoices = (voices: Voice[]): Voice[] => {
  const rank = (voice: Voice): number => {
    const tag = locale(voice);
    const region = /^(pt|por)-(br|bra)/.test(tag)
      ? 4
      : /^(pt|por)(-|$)/.test(tag)
        ? 2
        : 0;
    return region && region + (voice.requiresNetwork ? 0 : 1);
  };
  return voices
    .filter(voice => rank(voice) > 0)
    .sort((a, b) => rank(b) - rank(a));
};

/** Google lists each speaker twice: one offline, one that needs internet. */
export const voiceKey = (id: string): string =>
  id.toLowerCase().replace(/-(local|network)$/, '');

/** One entry per speaker; the offline one, which comes first, stays. */
export const distinctVoices = (voices: Voice[]): Voice[] => {
  const seen = new Set<string>();
  return voices.filter(voice => {
    const key = voiceKey(voice.id);
    return !seen.has(key) && !!seen.add(key);
  });
};

let systemVoices: Voice[] = [];

/** The phone's Portuguese voices, the best one first. */
export const portugueseVoices = async (refresh = false): Promise<Voice[]> => {
  if (refresh || systemVoices.length === 0) {
    systemVoices = rankPortugueseVoices(await getEngine('system').getVoices());
  }
  return systemVoices;
};

/** The voice the person picked, or the best one. */
export const systemPortugueseVoice = async (): Promise<Voice | null> => {
  const voices = (await portugueseVoices()).filter(
    voice => !jarvisSettings.offline || !voice.requiresNetwork,
  );
  return (
    voices.find(voice => voice.id === jarvisSettings.voiceId) ??
    voices[0] ??
    null
  );
};

export const speaksPortuguese = (voice: Voice): boolean =>
  voice.engine === 'supertonic' || /^(pt|por)/.test(locale(voice));

/** Null only when the phone has no Portuguese voice at all. */
export const resolveVoice = async (): Promise<Voice | null> => {
  const chosen = ttsStore.currentVoice;
  const usable =
    chosen && speaksPortuguese(chosen) && (await hasVoiceFile(chosen))
      ? chosen
      : null;
  if (jarvisSettings.voiceSource === 'app' && usable) {
    return usable;
  }
  return (await systemPortugueseVoice().catch(() => null)) ?? usable;
};

export const loadVoice = async (): Promise<Voice | null> => {
  const voice = await resolveVoice();
  if (voice) {
    await ttsRuntime.acquire(getEngine(voice.engine), async () => {});
  }
  return voice;
};

export interface Speaker {
  say: (text: string) => void;
  /** Resolves when the audio has ended. */
  finish: () => Promise<void>;
  cancel: () => Promise<void>;
}

/** Speaks text as it arrives, from the first clause on. */
export const openSpeaker = (voice: Voice, onStart: () => void): Speaker => {
  let started = false;
  const options = {
    firstChunk: 'clause' as const,
    speed: jarvisSettings.speechRate,
    onProgress: () => {
      if (!started) {
        started = true;
        onStart();
      }
    },
  };
  const engine = getEngine(voice.engine);
  const handle: StreamingHandle =
    voice.engine === 'supertonic'
      ? (engine as SupertonicEngine).playStreaming(voice, undefined, {
          ...options,
          language: PORTUGUESE,
          inferenceSteps: ttsStore.supertonicSteps,
        })
      : engine.playStreaming(voice, undefined, options);
  return {
    say: text => handle.appendText(speakable(text)),
    finish: () => handle.finalize(),
    cancel: () => handle.cancel(),
  };
};

let sample: Speaker | null = null;

/** Lets the person hear the current voice and speed. */
export const playSample = async (): Promise<void> => {
  await sample?.cancel();
  const voice = await loadVoice();
  if (!voice) {
    throw new Error('Este celular não tem uma voz em português.');
  }
  sample = openSpeaker(voice, () => {});
  sample.say('Oi! Eu sou o Jarvis. É assim que eu vou falar com você.');
  await sample.finish();
};
