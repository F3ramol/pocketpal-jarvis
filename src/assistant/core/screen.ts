import {tr} from './lang';
import {normalize} from './text';

const more = () => tr('(há mais itens)', '(there are more items)');

/** What a line says, without the number and the kind Android gave it. */
export const itemLabel = (line: string): string =>
  line.replace(/^\d+ (?:\[[^\]]*\] )?/, '').trim();

/** The same place, even when a clock or a counter on it moved. */
export const screenKey = (screen: string): string =>
  screen
    .split('\n')
    .map(line => itemLabel(line).replace(/\d+/g, '#'))
    .join('\n');

/** The lines of a screen likely to matter for the task, for an answer. */
export const compactScreen = (
  screen: string,
  task: string,
  limit: number,
  lineLimit = 70,
): string => {
  const words = normalize(task)
    .split(' ')
    .filter(word => word.length > 2);
  const [app = '', ...rest] = screen.split('\n');
  const lines = rest.map((line, index) => {
    const plain = ` ${normalize(line)} `;
    const rank = words.some(word => plain.includes(` ${word}`))
      ? 3
      : /^\d+ \[campo/.test(line)
        ? 2
        : /^\d+ \[texto\]/.test(line)
          ? 0
          : 1;
    const short = line.replace(/^(\d+) \[botão[^\]]*\] /, '$1 ');
    return {
      index,
      rank,
      text: short.length > lineLimit ? `${short.slice(0, lineLimit)}…` : short,
    };
  });
  let room = limit - app.length;
  const kept = [...lines]
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .filter(line => {
      room -= line.text.length + 1;
      return room >= 0;
    })
    .sort((a, b) => a.index - b.index);
  return [
    app.slice(0, limit),
    ...kept.map(line => line.text),
    ...(kept.length < lines.length ? [more()] : []),
  ].join('\n');
};
