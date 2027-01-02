import {lang, tr} from './lang';
import {parseNumber} from './number';

const LEADER =
  /^(?:(?:me )?(?:diz|diga|fala|fale) )?(?:(?:calcula|calcule|quanto) ?(?:que )?(?:e |eh |da |fica |sao |vale )?)(?:o resultado de )?/;

const toNumber = (written: string): number | null => {
  const text = written.trim();
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) {
    return Number(text.replace(/\./g, '').replace(',', '.'));
  }
  if (/^\d+([.,]\d+)?$/.test(text)) {
    return Number(text.replace(',', '.'));
  }
  return text === 'cem' ? 100 : text === 'mil' ? 1000 : parseNumber(text);
};

const spoken = (value: number): string => {
  const rounded = Math.round(value * 10_000) / 10_000;
  const close = Math.abs(rounded - value) > 1e-9;
  if (lang() === 'en') {
    return `It is ${close ? 'about ' : ''}${String(rounded).replace('-', 'minus ')}.`;
  }
  return `Dá ${close ? 'aproximadamente ' : ''}${String(rounded).replace('-', 'menos ').replace('.', ',')}.`;
};

/** Answers "quanto é 10 + 10" at once; null for anything it is not sure of. */
export const calculate = (order: string): string | null => {
  const plain = order
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  const sum = plain.replace(LEADER, '');
  // "10/12" or "10-12" alone is more likely a date or a score.
  if (sum === plain && /^\d+ ?[-/] ?\d+/.test(sum)) {
    return null;
  }
  const parts = sum
    .replace(/ ?(?:%|por cento) d[eoa] /g, ' / 100 * ')
    .replace(/ ?(?:percent|per cent) of /g, ' / 100 * ')
    .replace(/ (?:mais|plus) /g, ' + ')
    .replace(/ (?:menos|minus) /g, ' - ')
    .replace(
      / (?:vezes|multiplicado por|times|multiplied by) |(?<=\d) ?[x×] ?(?=\d)/g,
      ' * ',
    )
    .replace(/ (?:dividido por|dividido|divided by|over) | ?÷ ?/g, ' / ')
    .split(/([+\-*/])/);
  if (parts.length < 3 || parts.length % 2 === 0) {
    return null;
  }
  const first = toNumber(parts[0]!);
  if (first === null) {
    return null;
  }
  const terms = [first];
  for (let i = 1; i < parts.length; i += 2) {
    const value = toNumber(parts[i + 1]!);
    if (value === null) {
      return null;
    }
    const last = terms.length - 1;
    switch (parts[i]) {
      case '+':
        terms.push(value);
        break;
      case '-':
        terms.push(-value);
        break;
      case '*':
        terms[last]! *= value;
        break;
      default:
        if (value === 0) {
          return tr(
            'Não dá para dividir por zero.',
            'You cannot divide by zero.',
          );
        }
        terms[last]! /= value;
    }
  }
  const total = terms.reduce((a, b) => a + b, 0);
  return Math.abs(total) < 1e15 ? spoken(total) : null;
};
