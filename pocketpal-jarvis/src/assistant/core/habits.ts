import type {AndroidAction} from './protocol';
import {normalize} from './text';

/**
 * What worked once and can be done again without thinking. Steps are kept with
 * the words of each item, never its number, and are checked again as they run.
 */

export interface Habit {
  /** The order as it was said. */
  order: string;
  steps: AndroidAction[];
  wantsAnswer: boolean;
  /** The part of the order that was typed, which may change next time. */
  slot?: string;
  used: number;
  at: number;
}

const MAX_HABITS = 40;
const MAX_STEPS = 15;
/** "pesquisa arroz" alone fits too many other orders. */
const MIN_FIXED_WORDS = 2;
const MAX_SLOT_WORDS = 8;

/** Starts at a known place, wherever the phone was before. */
const ANCHORS = new Set<string>([
  'abrir_app',
  'abrir_site',
  'inicio',
  'sistema',
]);

export const parseHabits = (raw: string): Habit[] => {
  try {
    const habits = JSON.parse(raw || '[]') as Habit[];
    return Array.isArray(habits)
      ? habits.filter(
          habit =>
            typeof habit?.order === 'string' && Array.isArray(habit.steps),
        )
      : [];
  } catch {
    return [];
  }
};

const wordsOf = (text: string): string[] =>
  text
    .trim()
    .split(/\s+/)
    .filter(word => normalize(word));

const plain = (words: string[]): string => normalize(words.join(' '));

/** The order around the slot: what must be the same next time. */
const around = (
  order: string,
  slot: string,
): {before: string[]; after: string[]} | null => {
  const words = wordsOf(order);
  const size = wordsOf(slot).length;
  for (let i = 0; size > 0 && i + size <= words.length; i++) {
    if (plain(words.slice(i, i + size)) === normalize(slot)) {
      return {before: words.slice(0, i), after: words.slice(i + size)};
    }
  }
  return null;
};

/** Null when what was done could not be done again from anywhere. */
export const makeHabit = (
  order: string,
  steps: AndroidAction[],
  wantsAnswer: boolean,
): Habit | null => {
  const [first] = steps;
  const loose = steps.some(
    step =>
      ('alvo' in step && /^\d*$/.test(step.alvo ?? 'x')) ||
      step.acao === 'ler_tela',
  );
  if (!first || !ANCHORS.has(first.acao) || loose || steps.length > MAX_STEPS) {
    return null;
  }
  const typed = steps.filter(step => step.acao === 'digitar');
  const text = typed[0]?.texto ?? '';
  const fixed = text ? around(order, text) : null;
  const elsewhere = steps.some(
    step =>
      step.acao !== 'digitar' &&
      text !== '' &&
      normalize(JSON.stringify(Object.values(step))).includes(normalize(text)),
  );
  const changeable =
    typed.length === 1 &&
    !elsewhere &&
    fixed !== null &&
    fixed.before.length + fixed.after.length >= MIN_FIXED_WORDS;
  return {
    order,
    steps,
    wantsAnswer,
    ...(changeable ? {slot: text} : {}),
    used: 1,
    at: Date.now(),
  };
};

/** The habit an order asks for, with its own words in the place of the slot. */
export const findHabit = (
  order: string,
  habits: readonly Habit[],
): {habit: Habit; steps: AndroidAction[]} | null => {
  const wanted = normalize(order);
  const same = habits.find(habit => normalize(habit.order) === wanted);
  if (same) {
    return {habit: same, steps: same.steps};
  }
  const words = wordsOf(order);
  for (const habit of habits) {
    const fixed = habit.slot ? around(habit.order, habit.slot) : null;
    if (!fixed) {
      continue;
    }
    const {before, after} = fixed;
    const middle = words.slice(before.length, words.length - after.length);
    if (
      middle.length > 0 &&
      middle.length <= MAX_SLOT_WORDS &&
      plain(words.slice(0, before.length)) === plain(before) &&
      plain(words.slice(words.length - after.length)) === plain(after)
    ) {
      const texto = middle.join(' ').replace(/[.,!?]+$/, '');
      return {
        habit,
        steps: habit.steps.map(step =>
          step.acao === 'digitar' ? {...step, texto} : step,
        ),
      };
    }
  }
  return null;
};

/** Keeps the newest of each order; the least recent leave first. */
export const learn = (habits: readonly Habit[], habit: Habit): Habit[] =>
  [
    ...habits.filter(({order}) => normalize(order) !== normalize(habit.order)),
    habit,
  ].slice(-MAX_HABITS);

export const forget = (habits: readonly Habit[], habit: Habit): Habit[] =>
  habits.filter(({order}) => order !== habit.order);
