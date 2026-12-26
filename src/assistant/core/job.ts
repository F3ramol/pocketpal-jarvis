import {normalize, phonetic, similarity} from './text';

/** After this long a stopped order is no longer offered to be resumed. */
const PAUSED_MS = 30 * 60_000;
const MAX_AHEAD = 12;
/** Stages shown with their result, and stages shown still ahead. */
const SHOWN_DONE = 3;
const SHOWN_AHEAD = 5;

export interface DoneStage {
  stage: string;
  result: string;
}

/**
 * Everything needed to go on with an order. It is written down at every step,
 * so a pause, a correction or Android closing the app loses nothing.
 */
export interface Job {
  task: string;
  goal: string;
  wantsAnswer: boolean;
  done: DoneStage[];
  ahead: string[];
  notes: string[];
  /** What the person said afterwards, in their own words. */
  added: string[];
  at: number;
}

export const pausedJob = (
  job: Job | null | undefined,
  now = Date.now(),
): Job | null =>
  job && job.ahead.length > 0 && now - job.at < PAUSED_MS ? job : null;

export const renderPaused = (job: Job | null): string =>
  job
    ? `Tarefa parada: ${job.task} (falta: ${job.ahead.slice(0, 3).join('; ')})`
    : '';

export const parseJob = (raw: string): Job | null => {
  try {
    const job = JSON.parse(raw) as Job;
    const lists = [job.done, job.ahead, job.notes, job.added];
    return typeof job.task === 'string' && lists.every(Array.isArray)
      ? job
      : null;
  } catch {
    return null;
  }
};

/** The list with the current stage marked; the far ends are only counted. */
export const renderStages = (
  done: readonly DoneStage[],
  ahead: readonly string[],
): string => {
  const hidden = Math.max(0, done.length - SHOWN_DONE);
  const later = ahead.length - SHOWN_AHEAD;
  return [
    ...(hidden > 0 ? [`1 a ${hidden} [feitas]`] : []),
    ...done
      .slice(hidden)
      .map(
        ({stage, result}, i) =>
          `${hidden + i + 1} [feita] ${stage}${result ? ` (${result})` : ''}`,
      ),
    ...ahead
      .slice(0, SHOWN_AHEAD)
      .map(
        (stage, i) =>
          `${done.length + i + 1} ${i === 0 ? '[AGORA] ' : ''}${stage}`,
      ),
    ...(later > 0 ? [`(e mais ${later} depois)`] : []),
  ].join('\n');
};

/**
 * Puts new stages in the list. Kept stages stay as they were, so a detour
 * never makes the model forget where it was going. Null when nothing is new.
 */
export const mergeStages = (
  ahead: readonly string[],
  written: readonly string[],
  {keep, stuck}: {keep: boolean; stuck: boolean},
): string[] | null => {
  if (!keep) {
    return written.slice(0, MAX_AHEAD);
  }
  // A stage that does not end gives its place to smaller ones.
  const rest = stuck ? ahead.slice(1) : [...ahead];
  const known = new Set(rest.map(normalize));
  const fresh = written.filter(stage => !known.has(normalize(stage)));
  return fresh.length > 0 ? [...fresh, ...rest].slice(0, MAX_AHEAD) : null;
};

const NUMBERS =
  'zero um dois três quatro cinco seis sete oito nove dez onze doze';
const SPOKEN = new Map(
  normalize(NUMBERS)
    .split(' ')
    .map((word, i) => [String(i), word]),
);

/**
 * Names and numbers of the order that the plan left out. They are what a small
 * model drops, and what makes the result wrong; other words it may change.
 */
export const forgotten = (task: string, plan: string): string[] => {
  const words = normalize(plan).split(' ');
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
