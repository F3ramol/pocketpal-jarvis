import type {Voice} from '../../services/tts';

import {openSpeaker, type Speaker} from './voice';

/** The end of a sentence is worth waiting for, a long one is not. */
const QUIET_MS = 1500;

/**
 * The voice beside the work. The work never waits for it: while a sentence is
 * still being said, only the newest of the next ones is kept, so it always
 * tells what is happening now.
 */
export class Narrator {
  private voice: Promise<Voice | null> = Promise.resolve(null);
  private speaker: Speaker | null = null;
  private next: string | null = null;
  private last = '';
  private speaking: Promise<void> | null = null;
  private cut: () => void = () => {};

  use(voice: Promise<Voice | null>): void {
    this.voice = voice.catch(() => null);
    this.last = '';
  }

  say(text: string): void {
    if (text === this.last) {
      return;
    }
    this.last = text;
    this.next = text;
    this.speaking ??= this.run().finally(() => {
      this.speaking = null;
    });
  }

  private async run(): Promise<void> {
    const voice = await this.voice;
    while (voice && this.next) {
      const text = this.next;
      this.next = null;
      const speaker = openSpeaker(voice, () => {});
      this.speaker = speaker;
      try {
        speaker.say(text);
        // A cancelled stream may never report its end.
        await Promise.race([
          speaker.finish(),
          new Promise<void>(resolve => {
            this.cut = resolve;
          }),
        ]);
      } catch (error) {
        console.warn('[jarvis] narration failed:', error);
      }
      this.speaker = null;
    }
    this.next = null;
  }

  /** Resolves when another voice may speak, or the microphone may open. */
  async quiet(): Promise<void> {
    this.next = null;
    if (!this.speaking) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      this.speaking,
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, QUIET_MS);
      }),
    ]);
    clearTimeout(timer);
    this.stop();
  }

  stop(): void {
    this.next = null;
    this.speaker?.cancel().catch(() => {});
    this.cut();
  }
}
