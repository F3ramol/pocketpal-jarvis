import {lang} from '../core/lang';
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
  looksBroken,
  parseCustomVocabulary,
} from '../core/vocabulary';
import {jarvisSettings} from '../settings/jarvisSettings';

const FULL_CONTEXT = 1500; // 30 s
/** Whisper was trained on whole windows: much smaller ones cost accuracy. */
const MIN_CONTEXT = 640;
const MARGIN = 192;
/** Alternatives kept while decoding; 1 takes the first word that comes. */
const BEAM = 2;

/** What was heard last, before any correction; the log shows it. */
export const lastHeard = {raw: '', tier: ''};

/**
 * Whisper encodes a 30 s window however short the audio is. Half of it fits
 * most orders, with a good margin, in about half the time.
 */
export const audioContextFor = (pcmBytes: number): number => {
  const ms = pcmBytes / 32;
  const needed = Math.ceil(ms / 20) + MARGIN;
  return Math.min(
    FULL_CONTEXT,
    Math.max(MIN_CONTEXT, Math.ceil(needed / 64) * 64),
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
  const custom = parseCustomVocabulary(jarvisSettings.customWords);
  const apps = await getApps().catch(() => []);
  const audio = fromByteArray(pcm);
  const decode = (audioCtx: number) =>
    whisperAsrEngine.transcribe(audio, {
      tier,
      language: asrStore.spokenLanguage ?? lang(),
      prompt: buildWhisperPrompt(
        custom,
        apps.map(app => app.label),
      ),
      audioCtx,
      beamSize: BEAM,
    });
  const context = audioContextFor(pcm.length);
  let {text} = await decode(context);
  if (looksBroken(text, pcm.length / 32) && context < FULL_CONTEXT) {
    ({text} = await decode(FULL_CONTEXT));
  }
  lastHeard.raw = text.trim();
  lastHeard.tier = tier;
  // Names of apps are not forced here: opening one looks for what sounds
  // closest anyway, and an everyday word must stay as it was said.
  return isHallucination(text)
    ? ''
    : correctTranscript(text.trim(), buildVocabulary(custom));
};
