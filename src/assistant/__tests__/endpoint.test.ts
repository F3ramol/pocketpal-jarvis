import {SpeechEndpoint} from '../core/endpoint';

const CHUNK_MS = 50;

const chunk = (amplitude: number): Uint8Array => {
  const samples = new Int16Array(16 * CHUNK_MS);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.round(Math.sin(i / 4) * amplitude * 32767);
  }
  return new Uint8Array(samples.buffer);
};

const play = (parts: Array<[amplitude: number, ms: number]>) => {
  const endpoint = new SpeechEndpoint();
  let ms = 0;
  for (const [amplitude, length] of parts) {
    for (let t = 0; t < length; t += CHUNK_MS) {
      ms += CHUNK_MS;
      if (endpoint.push(chunk(amplitude))) {
        return {ms, heardMs: endpoint.take().length / 32};
      }
    }
  }
  return null;
};

describe('SpeechEndpoint', () => {
  it('ends soon after the person stops', () => {
    const result = play([[0.0005, 1000], [0.2, 1500], [0.0005, 3000]]); // prettier-ignore
    expect(result!.ms).toBeGreaterThanOrEqual(3350);
    expect(result!.ms).toBeLessThanOrEqual(3600);
    // The quiet around the sentence is cut.
    expect(result!.heardMs).toBeLessThan(2500);
    expect(result!.heardMs).toBeGreaterThan(1500);
  });

  it('hears speech that begins at once', () => {
    expect(play([[0.2, 1200], [0.0005, 2000]])).not.toBeNull(); // prettier-ignore
  });

  it('waits for who stops to think after a few words', () => {
    const quiet = 0.0005;
    const result = play([[quiet, 1000], [0.2, 600], [quiet, 1000], [0.2, 1500], [quiet, 3000]]); // prettier-ignore
    expect(result!.heardMs).toBeGreaterThan(3000);
  });

  it('keeps the beginning of a soft voice that starts at once', () => {
    // Below what counts as speech while the room is still unknown.
    const result = play([[0.012, 700], [0.0004, 200], [0.012, 1200], [0.0004, 3000]]); // prettier-ignore
    expect(result!.heardMs).toBeGreaterThan(2000);
  });

  it('also ends in a noisy place', () => {
    const result = play([[0.02, 1500], [0.3, 1500], [0.02, 3000]]); // prettier-ignore
    expect(result!.ms).toBeLessThanOrEqual(4000);
  });

  it('ignores silence and clicks', () => {
    expect(play([[0.0005, 5000]])).toBeNull();
    expect(play([[0.0005, 1500], [0.3, 100], [0.0005, 3000]])).toBeNull(); // prettier-ignore
  });
});
