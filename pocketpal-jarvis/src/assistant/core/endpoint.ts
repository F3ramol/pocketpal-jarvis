import {int16PcmToFloat32} from '../../services/asr/energyVad';

const BYTES_PER_MS = 32; // 16 kHz, mono, 16-bit

/** Silence that ends a sentence. */
export const HANG_MS = 900;
/** After only a few words the person is probably still thinking. */
export const SHORT_HANG_MS = 1200;
const SHORT_SPEECH_MS = 1500;
/** Enough after a yes or a no. */
export const QUICK_HANG_MS = 650;
/** Voiced audio needed to count as speech and not a click. */
export const MIN_SPEECH_MS = 200;
const LEAD_IN_MS = 500;
/** Kept after the last word; the rest of the pause is only decoding cost. */
const TAIL_MS = 300;
const MAX_MS = 25_000;

const NOISE_FRAMES = 40;
const NOISE_RANK = 3;
const MARGIN_DB = 8;
const QUIETEST_DB = -55;
/** Until the room is known, anything this loud is speech. */
const UNKNOWN_ROOM_DB = -38;
const KNOWN_ROOM_FRAMES = 20;
/** Speech near the phone is louder than this even in traffic. */
const LOUDEST_DB = -24;

const levelDb = (chunk: Uint8Array): number => {
  const samples = int16PcmToFloat32(chunk);
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i]! * samples[i]!;
  }
  return samples.length ? 10 * Math.log10(sum / samples.length + 1e-10) : -100;
};

/** Tells speech from the room it is heard in. */
class NoiseGate {
  private levels: number[] = [];

  /** Before this, a soft voice cannot be told from the room. */
  get knowsRoom(): boolean {
    return this.levels.length >= KNOWN_ROOM_FRAMES;
  }

  hear(chunk: Uint8Array): boolean {
    this.levels.push(levelDb(chunk));
    if (this.levels.length > NOISE_FRAMES) {
      this.levels.shift();
    }
    return this.isSpeech(chunk);
  }

  isSpeech(chunk: Uint8Array): boolean {
    const db = levelDb(chunk);
    const sorted = [...this.levels].sort((a, b) => a - b);
    const room = sorted[Math.min(NOISE_RANK, sorted.length) - 1]!;
    const ceiling = this.knowsRoom ? LOUDEST_DB : UNKNOWN_ROOM_DB;
    return db >= Math.min(ceiling, Math.max(QUIETEST_DB, room + MARGIN_DB));
  }
}

/**
 * Finds one spoken sentence in a live stream. Speech is judged against the
 * room's own noise, so it also ends in a noisy place, where a fixed threshold
 * would keep listening.
 */
export class SpeechEndpoint {
  private readonly gate = new NoiseGate();
  private chunks: Uint8Array[] = [];
  private bytes = 0;
  private speechBytes = 0;
  private silentBytes = 0;

  constructor(private readonly quick = false) {}

  get hasSpeech(): boolean {
    return this.speechBytes >= MIN_SPEECH_MS * BYTES_PER_MS;
  }

  private get hangBytes(): number {
    const ms = this.quick
      ? QUICK_HANG_MS
      : this.speechBytes < SHORT_SPEECH_MS * BYTES_PER_MS
        ? SHORT_HANG_MS
        : HANG_MS;
    return ms * BYTES_PER_MS;
  }

  /** True once the sentence has ended. */
  push(chunk: Uint8Array): boolean {
    this.chunks.push(chunk);
    this.bytes += chunk.length;
    const knewRoom = this.gate.knowsRoom;
    const isSpeech = this.gate.hear(chunk);
    if (!knewRoom && this.gate.knowsRoom && !this.hasSpeech) {
      this.hearAgain();
      return false;
    }
    if (isSpeech) {
      this.speechBytes += chunk.length;
      this.silentBytes = 0;
    } else {
      this.silentBytes += chunk.length;
    }
    const paused = this.silentBytes >= this.hangBytes;
    if (!this.hasSpeech) {
      if (this.speechBytes === 0 || paused) {
        this.speechBytes = 0;
        this.trimLeadIn();
      }
      return false;
    }
    return paused || this.bytes >= MAX_MS * BYTES_PER_MS;
  }

  take(): Uint8Array {
    const pcm = new Uint8Array(this.bytes);
    let offset = 0;
    for (const chunk of this.chunks) {
      pcm.set(chunk, offset);
      offset += chunk.length;
    }
    const spare = this.silentBytes - TAIL_MS * BYTES_PER_MS;
    return spare > 0 ? pcm.subarray(0, pcm.length - spare) : pcm;
  }

  /**
   * Now that the room is known, the first second is judged again: whoever
   * began to speak softly right away was taken for noise.
   */
  private hearAgain(): void {
    const loud = this.chunks.map(chunk => this.gate.isSpeech(chunk));
    const size = (from: number, wanted: boolean) =>
      this.chunks
        .slice(from)
        .reduce(
          (sum, chunk, i) =>
            sum + (loud[from + i] === wanted ? chunk.length : 0),
          0,
        );
    this.speechBytes = size(0, true);
    this.silentBytes = size(loud.lastIndexOf(true) + 1, false);
    if (this.speechBytes === 0) {
      this.trimLeadIn();
    }
  }

  private trimLeadIn(): void {
    if (!this.gate.knowsRoom) {
      return;
    }
    while (
      this.chunks.length > 1 &&
      this.bytes - this.chunks[0]!.length >= LEAD_IN_MS * BYTES_PER_MS
    ) {
      this.bytes -= this.chunks.shift()!.length;
    }
    this.silentBytes = Math.min(this.silentBytes, this.bytes);
  }
}
