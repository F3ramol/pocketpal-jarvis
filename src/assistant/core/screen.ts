import {normalize} from './text';

const MORE = '(Há mais itens: ler_tela mostra a lista maior.)';

const LISTED = 3;

/** What a line says, without the number and the kind Android gave it. */
export const itemLabel = (line: string): string =>
  line.replace(/^\d+ (?:\[[^\]]*\] )?/, '').trim();

/** The same place, even when a clock or a counter on it moved. */
export const screenKey = (screen: string): string =>
  screen
    .split('\n')
    .map(line => itemLabel(line).replace(/\d+/g, '#'))
    .join('\n');

/**
 * Whether the place itself (the app, its texts, a filled field) already shows
 * what a stage is about. A button does not count: seeing "Entrar" is not
 * having entered.
 */
export const showsStage = (
  screen: string | undefined,
  stage: string,
): boolean => {
  // The first word says what to do; the others, with what.
  const words = normalize(stage)
    .split(' ')
    .slice(1)
    .filter(word => word.length > 3);
  const [app = '', ...items] = (screen ?? '').split('\n');
  const place = normalize(
    [
      app.replace(/^App: /, ''),
      ...items.filter(line => /^\d+ \[(?:texto|campo)\]/.test(line)),
    ].join(' '),
  );
  const shown = words.filter(word => place.includes(word)).length;
  return words.length > 0 && shown * 2 >= words.length;
};

/**
 * Whether anything on the screen has to do with a stage. When nothing does,
 * something else may be in the way, and it is worth asking the model.
 */
export const mentionsStage = (
  screen: string | undefined,
  stage: string,
): boolean => {
  const plain = normalize(screen ?? '');
  return normalize(stage)
    .split(' ')
    .filter(word => word.length > 3)
    .some(word => plain.includes(word.slice(0, 5)));
};

export interface ScreenChange {
  /** For the model, in one line. Empty when nothing changed. */
  text: string;
  /** What was not there before, when the rest of the screen was. */
  fresh: string[];
}

/**
 * Says what the last step did to the screen. A small model does not notice by
 * itself that a warning came up or that it ended up in another app.
 */
export const screenChange = (
  before: string | undefined,
  after: string | undefined,
): ScreenChange => {
  if (!before || !after || before === after) {
    return {text: '', fresh: []};
  }
  const [appBefore = '', ...linesBefore] = before.split('\n');
  const [appAfter = '', ...linesAfter] = after.split('\n');
  const name = (line: string) => line.replace(/^App: /, '');
  if (appBefore !== appAfter) {
    return {
      text: `Mudou na tela: saiu de ${name(appBefore)} e agora está em ${name(appAfter)}.`,
      fresh: [],
    };
  }
  const old = new Set(linesBefore.map(itemLabel));
  const now = new Set(linesAfter.map(itemLabel));
  const came = [...now].filter(label => !old.has(label));
  const left = [...old].filter(label => !now.has(label));
  if (came.length > now.size / 2 && left.length > old.size / 2) {
    return {text: 'Mudou na tela: é outra tela do mesmo app.', fresh: []};
  }
  const list = (labels: string[]) =>
    labels
      .slice(0, LISTED)
      .map(label => `"${label.slice(0, 40)}"`)
      .join(', ') + (labels.length > LISTED ? ' e mais' : '');
  const parts = [
    ...(came.length > 0 ? [`apareceu ${list(came)}`] : []),
    ...(left.length > 0 ? [`sumiu ${list(left)}`] : []),
  ];
  return {
    text: parts.length > 0 ? `Mudou na tela: ${parts.join('; ')}.` : '',
    fresh: came,
  };
};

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
  fresh: readonly string[] = [],
): string => {
  const words = normalize(task)
    .split(' ')
    .filter(word => word.length > 2);
  const [app = '', ...rest] = screen.split('\n');
  const lines = rest.map((line, index) => {
    const plain = ` ${normalize(line)} `;
    const rank = words.some(word => plain.includes(` ${word}`))
      ? 3
      : fresh.includes(itemLabel(line)) || /^\d+ \[campo/.test(line)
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
