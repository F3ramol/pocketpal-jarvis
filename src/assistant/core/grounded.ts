import {normalize, phonetic, similarity} from './text';

const EMPTY = new Set(
  (
    'voce para pelo pela com que qual quais quer queria isso esse essa este ' +
    'esta mais agora aqui estou vou fazer pedido pediu pode sobre uma meu ' +
    'minha seu sua pronto certo preciso saber dizer coisa'
  ).split(' '),
);

const content = (text: string): string[] =>
  normalize(text)
    .split(' ')
    .filter(word => word.length > 3 && !EMPTY.has(word));

/**
 * The part of a sentence that comes from what it should be about, from 0 to 1.
 * A small model writes nicely and may write about anything: what is not about
 * this is never spoken.
 */
export const groundedShare = (text: string, source: string): number => {
  const words = content(text);
  const known = normalize(source).split(' ');
  const sounds = known.map(phonetic);
  const found = words.filter(
    word =>
      known.some(other => other.slice(0, 5) === word.slice(0, 5)) ||
      sounds.some(sound => similarity(sound, phonetic(word)) >= 0.8),
  );
  return words.length > 0 ? found.length / words.length : 0;
};

/** Whether what was written is only the name of the command, said again. */
export const isEcho = (text: string, commands: readonly string[]): boolean => {
  const plain = normalize(text);
  return !plain || commands.some(command => normalize(command) === plain);
};

/** The person did not understand the question: it is no answer to it. */
export const isConfused = (reply: string): boolean =>
  /^(?:eu )?(?:nao (?:entendi|sei|compreendi)|como assim|o que|que|hein|oi|perguntar o que|do que voce)\b.{0,25}$/.test(
    normalize(reply),
  );
