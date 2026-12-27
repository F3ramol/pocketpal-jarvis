import {
  lineOf,
  parseText,
  parseTyped,
  parseWords,
  sentenceGrammar,
  wordGrammar,
} from '../core/telegram';

describe('what the model writes', () => {
  it('takes the words out of what is around them', () => {
    expect(parseWords('Busca: "peso da tilápia".')).toBe('peso da tilápia');
    expect(lineOf('<think>hm</think>\n12\nporque sim')).toBe('12');
    expect(parseText('Oi!\n\nTudo bem?')).toBe('Oi! Tudo bem?');
  });

  it('leaves a message as it was written', () => {
    expect(parseTyped('"Oi: tudo bem?"')).toBe('Oi: tudo bem?');
  });

  it('allows only what exists, whatever its name has', () => {
    expect(wordGrammar(['1', 'abrir "X"'])).toBe(
      'root ::= "1" | "abrir \\"X\\""',
    );
    expect(sentenceGrammar('Vou ')).toContain('"Vou "');
  });
});
