import {groundedShare} from '../core/grounded';
import {narrate} from '../core/narrate';
import type {AndroidAction} from '../core/protocol';
import {parseText, sentenceGrammar} from '../core/telegram';
import {inventedNumbers} from '../search/web';

import {phraseManual} from './manuals';
import {clip, message, type Mind} from './turn';

/**
 * Everything Jarvis says is written here by the light model, from the few
 * words of whoever thought it. The code checks each sentence against what it
 * should be about, and has a plain one ready for when it does not fit.
 */

const TOKENS = 45;
const MAX_CHARS = 170;
const MIN_WORDS = 3;
/** Later than this a step is already over. */
const LATE_MS = 2500;
const GROUNDED = 0.5;

/** Null when the sentence is not about what it had to tell. */
const write = async (
  mind: Mind,
  task: string,
  /** What it has to tell, besides the order itself. */
  facts: string,
  request: string,
  grammar: string,
): Promise<string | null> => {
  const source = [`A pessoa pediu: "${clip(task, 300)}"`, facts, request]
    .filter(Boolean)
    .join('\n');
  const text = parseText(
    await mind.ask([message('system', phraseManual), message('user', source)], {
      who: 'fast',
      quiet: true,
      grammar,
      limit: TOKENS,
    }),
  );
  return /[.!?]$/.test(text) &&
    text.length <= MAX_CHARS &&
    text.split(/\s+/).length >= MIN_WORDS &&
    // Not against the request: its own words would make anything pass.
    groundedShare(text, `${task} ${facts}`) >= GROUNDED &&
    inventedNumbers(text, source).length === 0
    ? text
    : null;
};

const QUESTION = 'root ::= [^ \\n?] [^\\n?]{9,130} "?"';

/**
 * A question the person can answer without knowing what went on: it always
 * says what it is about.
 */
export const phraseQuestion = async (
  mind: Mind,
  task: string,
  missing: string,
): Promise<string> => {
  const about = `Sobre "${clip(task, 90)}":`;
  const text = await write(
    mind,
    task,
    `Falta saber: ${missing}`,
    `Escreva a pergunta para a pessoa, dizendo do que se trata.`,
    QUESTION,
  ).catch(() => null);
  if (!text || !text.endsWith('?')) {
    const plain = missing.replace(/[.?!]+$/, '');
    return /^(?:qual|quais|que|quem|onde|quando|quant[oa]s?|como|é)\b/i.test(
      plain,
    )
      ? `${about} ${plain}?`
      : `${about} preciso saber ${plain}. Pode me dizer?`;
  }
  return groundedShare(text, task) >= 0.3 ? text : `${about} ${text}`;
};

/** What is about to be done, said while the strong one looks at the screen. */
export const phraseIdea = (mind: Mind, task: string): Promise<string | null> =>
  write(
    mind,
    task,
    '',
    'Diga em uma frase o que você vai fazer.',
    sentenceGrammar('Vou '),
  );

/** What was done, once all of it is. */
export const phraseDone = async (
  mind: Mind,
  task: string,
  done: readonly string[],
): Promise<string> =>
  (await write(
    mind,
    task,
    `Já foi feito:\n${done.slice(-6).join('\n')}`,
    'Conte à pessoa em uma frase o que ficou pronto.',
    sentenceGrammar('Pronto, '),
  ).catch(() => null)) ?? 'Pronto.';

/**
 * Tells the steps. With two models the light one writes them while the strong
 * one goes on working; with only one, writing them would stop the work, so the
 * code says them.
 */
export const createTeller = (
  mind: Mind,
  task: string,
  say: ((text: string) => void) | undefined,
) => {
  let latest = 0;
  let busy = false;
  return (action: AndroidAction): void => {
    const plain = narrate(action);
    if (!say || !plain) {
      return;
    }
    const turn = ++latest;
    if (!mind.two || busy) {
      say(plain);
      return;
    }
    busy = true;
    let told = false;
    const tell = (text: string) => {
      if (!told && turn === latest) {
        say(text);
      }
      told = true;
    };
    const timer = setTimeout(() => tell(plain), LATE_MS);
    write(
      mind,
      task,
      `Agora: ${plain}`,
      'Conte à pessoa este passo em uma frase curta.',
      sentenceGrammar('Estou '),
    )
      .then(text =>
        // The step itself has to be in it, not only the order.
        tell(text && groundedShare(plain, text) >= GROUNDED ? text : plain),
      )
      .catch(() => tell(plain))
      .finally(() => {
        clearTimeout(timer);
        busy = false;
      });
  };
};
