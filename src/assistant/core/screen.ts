import {normalize} from './text';

const MORE = '(Há mais itens: ler_tela mostra a lista maior.)';

/**
 * The model reads the whole screen again at every step, and on a phone that is
 * most of the wait. This keeps the lines likely to matter for the task, with
 * the numbers Android gave them.
 */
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
    const short = line.replace(/^(\d+) \[botão\] /, '$1 ');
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
    ...(kept.length < lines.length ? [MORE] : []),
  ].join('\n');
};
