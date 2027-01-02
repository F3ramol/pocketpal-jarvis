import AudioRecord from '@fugood/react-native-audio-pcm-stream';
import {toByteArray} from 'base64-js';

import {
  ASR_BITS_PER_SAMPLE,
  ASR_CHANNELS,
  ASR_CHUNK_BYTES,
  ASR_SAMPLE_RATE,
} from '../../services/asr/constants';
import {inputLevel, int16PcmToFloat32} from '../../services/asr/energyVad';
import {SpeechEndpoint} from '../core/endpoint';
import {tr} from '../core/lang';

/** The recorder's thread frees it after a stop; an earlier restart loses it. */
const SETTLE_MS = 150;
/** A mic that sends nothing by then has failed. */
const NO_AUDIO_MS = 3000;

let settled: Promise<void> = Promise.resolve();

export interface ListenOptions {
  signal: AbortSignal;
  /** Give up if nobody speaks within this long. */
  waitMs: number;
  /** A yes or a no is expected: a short silence ends it. */
  quick?: boolean;
  /** The mic is really open: what is said from now on is heard. */
  onReady?: () => void;
  onLevel?: (level: number) => void;
}

export interface Listening {
  /** The sentence as 16 kHz PCM, or null when nothing was said. */
  done: Promise<Uint8Array | null>;
  /** Ends the sentence now; false when nothing was said yet. */
  finish: () => boolean;
  /** Closes the mic and drops what was heard. */
  stop: () => void;
}

/** Opens the mic at once; nothing else needs to be loaded for that. */
export const listen = ({
  signal,
  waitMs,
  quick,
  onReady,
  onLevel,
}: ListenOptions): Listening => {
  const endpoint = new SpeechEndpoint(quick);
  let stopped = false;
  let end: (result: Uint8Array | null) => void = () => {
    stopped = true;
  };

  const run = async (): Promise<Uint8Array | null> => {
    await settled;
    if (signal.aborted || stopped) {
      return null;
    }
    await AudioRecord.init({
      sampleRate: ASR_SAMPLE_RATE,
      channels: ASR_CHANNELS,
      bitsPerSample: ASR_BITS_PER_SAMPLE,
      bufferSize: ASR_CHUNK_BYTES,
      wavFile: '',
    });
    if (signal.aborted || stopped) {
      return null;
    }
    let subscription: {remove: () => void} | null = null;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    let noAudio: ReturnType<typeof setTimeout> | undefined;
    let onAbort = () => {};
    try {
      return await new Promise<Uint8Array | null>((resolve, reject) => {
        end = resolve;
        onAbort = () => resolve(null);
        signal.addEventListener('abort', onAbort);
        noAudio = setTimeout(
          () =>
            reject(
              new Error(
                tr(
                  'O microfone não enviou áudio.',
                  'The microphone sent no audio.',
                ),
              ),
            ),
          NO_AUDIO_MS,
        );
        giveUp = setTimeout(() => {
          if (!endpoint.hasSpeech) {
            resolve(null);
          }
        }, waitMs);
        let count = 0;
        subscription = AudioRecord.on('data', (data: string) => {
          clearTimeout(noAudio);
          const chunk = toByteArray(data);
          if (count === 0) {
            onReady?.();
          }
          if (++count % 2 === 0) {
            onLevel?.(inputLevel(int16PcmToFloat32(chunk)));
          }
          if (endpoint.push(chunk)) {
            resolve(endpoint.take());
          }
        }) as unknown as {remove: () => void};
        AudioRecord.start();
      });
    } finally {
      clearTimeout(giveUp);
      clearTimeout(noAudio);
      signal.removeEventListener('abort', onAbort);
      (subscription as {remove: () => void} | null)?.remove();
      Promise.resolve(AudioRecord.stop()).catch(() => {});
      settled = new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    }
  };

  return {
    done: run(),
    finish: () => {
      if (!endpoint.hasSpeech) {
        return false;
      }
      end(endpoint.take());
      return true;
    },
    stop: () => end(null),
  };
};
