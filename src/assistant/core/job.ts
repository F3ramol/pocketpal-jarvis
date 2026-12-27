import {normalize, phonetic, similarity} from './text';

/** After this long a stopped order is no longer offered to be resumed. */
const PAUSED_MS = 30 * 60_000;
/**
 * Everything needed to go on with an order. It is written down at every step,
 * so a pause, a correction or Android closing the app loses nothing.
 */
export interface Job {
  task: string;
  wantsAnswer: boolean;
  /** What was done, one line each. */
  done: string[];
  notes: string[];
  /** What the person said afterwards, in their own words. */
  added: string[];
  at: number;
}

export const pausedJob = (
  job: Job | null | undefined,
  now = Date.now(),
): Job | null => (job && now - job.at < PAUSED_MS ? job : null);

export const renderPaused = (job: Job | null): string =>
  job
    ? `Tarefa parada: ${job.task} (último passo: ${job.done.at(-1) ?? 'nenhum'})`
    : '';

export const parseJob = (raw: string): Job | null => {
  try {
    const job = JSON.parse(raw) as Job;
    const lists = [job.done, job.notes, job.added];
    return typeof job.task === 'string' &&
      lists.every(Array.isArray) &&
      // Before the cycle, an order was kept as a list of stages.
      lists.flat().every(line => typeof line === 'string')
      ? job
      : null;
  } catch {
    return null;
  }
};

const NUMBERS =
  'zero um dois três quatro cinco seis sete oito nove dez onze doze';
const SPOKEN = new Map(
  normalize(NUMBERS)
    .split(' ')
    .map((word, i) => [String(i), word]),
);

/**
 * Names and numbers of the order that nothing done so far mentions. They are
 * what a small model drops; other words it may change.
 */
export const forgotten = (task: string, made: string): string[] => {
  const words = normalize(made).split(' ');
  const has = (wanted: string) => {
    const plain = normalize(wanted);
    if (/^\d+$/.test(plain)) {
      return words.includes(plain) || words.includes(SPOKEN.get(plain) ?? '');
    }
    const sound = phonetic(wanted);
    return words.some(
      word =>
        (plain.length > 3 && word.includes(plain)) ||
        word === plain ||
        similarity(phonetic(word), sound) >= 0.75,
    );
  };
  // A capital letter at the start of a sentence says nothing.
  const spoken = task.trim().split(/\s+/);
  const names = spoken
    .filter((_, i) => i > 0 && !/[.!?:]$/.test(spoken[i - 1]!))
    .map(word => word.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(word => word.length > 1 && /^\p{Lu}/u.test(word));
  const numbers = task.match(/\d+/g) ?? [];
  return [...new Set([...names, ...numbers])].filter(
    word => normalize(word) !== 'jarvis' && !has(word),
  );
};
