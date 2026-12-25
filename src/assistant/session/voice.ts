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

/** The phone's best offline Brazilian voice; any Portuguese one as fallback. */
export const pickPortugueseVoice = (voices: Voice[]): Voice | null => {
  const rank = (voice: Voice): number => {
    const tag = locale(voice);
    const region = /^(pt|por)-(br|bra)/.test(tag)
      ? 4
      : /^(pt|por)(-|$)/.test(tag)
        ? 2
        : 0;
    return region && region + (voice.requiresNetwork ? 0 : 1);
  };
  const best = [...voices].sort((a, b) => rank(b) - rank(a))[0];
  return best && rank(best) > 0 ? best : null;
};

let systemVoice: Voice | null = null;

export const systemPortugueseVoice = async (): Promise<Voice | null> => {
  systemVoice ??= pickPortugueseVoice(await getEngine('system').getVoices());
  return systemVoice;
};

const speaksPortuguese = (voice: Voice): boolean =>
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
