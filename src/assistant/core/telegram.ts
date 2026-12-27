/**
 * What the model writes when it chooses is one number or one word, and a
 * grammar holds only that. Whatever takes thinking (an answer, the words of a
 * search) is written freely and read leniently: a forced format helps a small
 * model to choose, and hurts it when it reasons.
 */

/** One of these words and nothing else. */
export const wordGrammar = (words: readonly string[]): string =>
  `root ::= ${words
    .map(word => `"${word.replace(/[\\"]/g, '\\$&')}"`)
    .join(' | ')}`;

/** Any one sentence that begins like this. */
export const sentenceGrammar = (opening: string): string =>
  `root ::= "${opening}" [^\\n.!?]{3,110} "."`;

/** The one line that counts, without the thoughts some models write first. */
export const lineOf = (raw: string): string =>
  raw
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/```\w*/g, '')
    .trim()
    .split('\n')[0]!
    .trim();

/** The words of a search, a sum or a name: one line, without decoration. */
export const parseWords = (raw: string): string =>
  lineOf(raw)
    .replace(/^[\p{L} ]{1,20}:\s+/u, '')
    .replace(/["“”`]+|\*\*/g, '')
    .replace(/[.!?]+$/, '')
    .trim();

const withoutThoughts = (raw: string): string =>
  raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/```\w*/g, '');

/** Everything written, as one text to be spoken. */
export const parseText = (raw: string): string =>
  withoutThoughts(raw)
    .replace(/\s*\n+\s*/g, ' ')
    .trim();

/** What goes into a field, as written: a message keeps its "?". */
export const parseTyped = (raw: string): string =>
  lineOf(raw)
    .replace(/^["“'`]+|["”'`]+$/g, '')
    .trim();
