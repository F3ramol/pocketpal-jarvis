import {fromByteArray} from 'base64-js';

import {whisperAsrEngine} from '../../services/asr';
import type {AsrTier} from '../../services/asr';
import {asrStore} from '../../store/ASRStore';
import {getApps} from '../core/AndroidActions';
import {
  buildVocabulary,
  buildWhisperPrompt,
  correctTranscript,
  isHallucination,
  parseCustomVocabulary,
} from '../core/vocabulary';
import {jarvisSettings} from '../settings/jarvisSettings';

const FULL_CONTEXT = 1500; // 30 s
const MIN_CONTEXT = 384;

/**
 * Whisper encodes a 30 s window however short the audio is. A window that
 * fits the sentence, plus a margin, cuts most of that time.
 */
export const audioContextFor = (pcmBytes: number): number => {
  const ms = pcmBytes / 32;
  const needed = Math.ceil(ms / 20) + 128;
  return Math.min(
    FULL_CONTEXT,
    Math.max(MIN_CONTEXT, Math.ceil(needed / 64) * 64),
  );
};

export const currentVocabulary = async (): Promise<string[]> => {
  const apps = await getApps().catch(() => []);
  return buildVocabulary(
    parseCustomVocabulary(jarvisSettings.customWords),
    apps.map(app => app.label),
  );
};

/**
 * Portuguese is fixed rather than detected: detection takes one more encoder
 * pass, and a short order with an English name in it is often taken for
 * English. A language picked in PocketPal's settings still wins.
 */
export const transcribe = async (
  pcm: Uint8Array,
  tier: AsrTier,
): Promise<string> => {
  const vocabulary = await currentVocabulary();
  const audio = fromByteArray(pcm);
  const decode = (audioCtx: number) =>
    whisperAsrEngine.transcribe(audio, {
      tier,
      language: asrStore.spokenLanguage ?? 'pt',
      prompt: buildWhisperPrompt(vocabulary),
      audioCtx,
    });
  const context = audioContextFor(pcm.length);
  let {text} = await decode(context);
  if (!text.trim() && context < FULL_CONTEXT) {
    ({text} = await decode(FULL_CONTEXT));
  }
  return isHallucination(text)
    ? ''
    : correctTranscript(text.trim(), vocabulary);
};
