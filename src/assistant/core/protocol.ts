/** The JSON the model writes, one object per step. */

export const SYSTEM_COMMANDS = [
  'lanterna_ligar',
  'lanterna_desligar',
  'volume_aumentar',
  'volume_diminuir',
  'volume_mudo',
  'midia_tocar',
  'midia_pausar',
  'midia_proxima',
  'midia_anterior',
  'notificacoes',
  'recentes',
  'bloquear_tela',
  'captura_de_tela',
  'config_wifi',
  'config_bluetooth',
  'timer',
  'alarme',
] as const;

export type SystemCommand = (typeof SYSTEM_COMMANDS)[number];

export type AndroidAction =
  | {acao: 'abrir_app'; app: string}
  | {acao: 'abrir_site'; url: string; app?: string}
  | {acao: 'tocar'; alvo: string}
  | {acao: 'digitar'; texto: string; alvo?: string}
  | {acao: 'enter'}
  | {acao: 'rolar'; direcao: 'baixo' | 'cima'}
  | {acao: 'voltar'}
  | {acao: 'inicio'}
  | {acao: 'ler_tela'}
  | {acao: 'ler_pagina'}
  | {acao: 'sistema'; comando: SystemCommand; valor?: string};

export type NoteAction =
  | {acao: 'anotar'; texto: string}
  | {acao: 'guardar'; texto: string}
  | {acao: 'apagar_nota'; numero: string};

export type JarvisAction =
  | AndroidAction
  | NoteAction
  | {acao: 'responder'; texto: string};

export const isNoteAction = (action: JarvisAction): action is NoteAction =>
  action.acao === 'anotar' ||
  action.acao === 'guardar' ||
  action.acao === 'apagar_nota';

export const isAndroidAction = (
  action: JarvisAction | null,
): action is AndroidAction =>
  action !== null && action.acao !== 'responder' && !isNoteAction(action);

const text = {type: 'string'};
/** Short, or a small model would write instead of working. */
const note = {type: 'string', maxLength: 120};
/** Steps in one answer. More, and it would be guessing screens ahead. */
const MAX_SEQUENCE = 6;

const variant = (
  acao: string,
  properties: Record<string, unknown> = {},
  required: string[] = Object.keys(properties),
) => ({
  type: 'object',
  properties: {acao: {const: acao}, ...properties},
  required: ['acao', ...required],
  additionalProperties: false,
});

/** What may go in a sequence: nothing that only makes sense after looking. */
const sequence = {
  type: 'array',
  minItems: 2,
  maxItems: MAX_SEQUENCE,
  items: {
    oneOf: [
      variant('abrir_app', {app: text}),
      variant('abrir_site', {url: text, app: text}, ['url']),
      variant('tocar', {alvo: text}),
      variant('digitar', {texto: text, alvo: text}, ['texto']),
      variant('enter'),
      variant('rolar', {direcao: {enum: ['baixo', 'cima']}}),
      variant('voltar'),
      variant('inicio'),
      variant('ler_pagina'),
    ],
  },
};

const stageList = {
  type: 'array',
  minItems: 1,
  maxItems: 8,
  items: {type: 'string', maxLength: 70},
};

/**
 * Before the stages the model says in its own words what is wanted, which
 * undoes "it", "that one" and what the recognizer misheard.
 */
export const planSchema = () =>
  variant('planejar', {
    entendi: {type: 'string', maxLength: 120},
    responder_no_fim: {enum: ['sim', 'nao']},
    etapas: stageList,
  });

export const noteSchema = () => variant('anotar', {texto: note});

export const answerSchema = () => variant('responder', {texto: text});

/**
 * The first turn: talk, or use the phone. llama.cpp turns this into a grammar,
 * so even a small model can only write one of these. "acao" comes first, which
 * lets an answer be spoken as it streams.
 */
export const routeSchema = (recipes: object[] = [], paused = false) => ({
  oneOf: [
    answerSchema(),
    planSchema(),
    ...(paused ? [variant('continuar')] : []),
    ...recipes,
    variant('guardar', {texto: note}),
    variant('apagar_nota', {numero: text}),
  ],
});

/**
 * What one turn inside a stage may be. The order of the fields is the order of
 * the thinking: what is on the screen, whether it fits, and only then the act.
 * `targets` are the items really on the screen: nothing else can be tapped.
 */
export const stageSchema = ({
  onlyChange = false,
  canAnswer = false,
  targets = [],
  fields = [],
}: {
  onlyChange?: boolean;
  canAnswer?: boolean;
  targets?: string[];
  fields?: string[];
} = {}) => {
  const thinking = (
    fits: 'sim' | 'nao',
    properties: Record<string, unknown>,
    required: string[] = Object.keys(properties),
  ) => ({
    type: 'object',
    properties: {
      vejo: {type: 'string', maxLength: 60},
      encaixa: {const: fits},
      ...properties,
    },
    required: ['vejo', 'encaixa', ...required],
    additionalProperties: false,
  });
  // The new stages alone would make it forget the ones it did not repeat.
  const change = thinking('nao', {
    etapas: stageList,
    resto: {enum: ['manter', 'trocar']},
  });
  if (onlyChange) {
    return change;
  }
  const act = (acao: string, properties: Record<string, unknown> = {}) =>
    thinking(
      'sim',
      {
        acao: {const: acao},
        ...properties,
        terminou: {enum: ['sim', 'nao']},
        nota: note,
      },
      ['acao', ...Object.keys(properties), 'terminou'],
    );
  const oneOf = (values: string[]) =>
    values.length > 0 ? {enum: values} : text;
  return {
    oneOf: [
      act('tocar', {alvo: oneOf(targets)}),
      // The grammar moves optional fields to the end, after "terminou", so an
      // action with one is written as two.
      act('digitar', {texto: text, alvo: oneOf(fields)}),
      act('digitar', {texto: text}),
      act('varios', {passos: sequence}),
      act('abrir_app', {app: text}),
      act('abrir_site', {url: text}),
      act('abrir_site', {url: text, app: text}),
      act('enter'),
      act('rolar', {direcao: {enum: ['baixo', 'cima']}}),
      act('voltar'),
      act('inicio'),
      act('ler_tela'),
      act('ler_pagina'),
      act('sistema', {comando: {enum: [...SYSTEM_COMMANDS]}}),
      act('sistema', {comando: {enum: ['timer', 'alarme']}, valor: text}),
      thinking('sim', {acao: {const: 'etapa_feita'}}),
      thinking('sim', {acao: {const: 'anotar'}, texto: note}),
      ...(canAnswer
        ? [thinking('sim', {acao: {const: 'responder'}, texto: text})]
        : []),
      change,
    ],
  };
};

const stripThinking = (raw: string): string =>
  raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, '');

/** The first balanced {...} in `raw`, ignoring braces inside strings. */
const firstObject = (raw: string): string | null => {
  const start = raw.indexOf('{');
  if (start < 0) {
    return null;
  }
  let depth = 0;
  let inString = false;
  for (let i = start; i < raw.length; i++) {
    const char = raw[i];
    if (inString) {
      if (char === '\\') {
        i++;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth++;
    } else if (char === '}' && --depth === 0) {
      return raw.slice(start, i + 1);
    }
  }
  return null;
};

const str = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';

/** The note that came along with a step. */
export const parseNote = (raw: string): string => {
  const json = firstObject(raw);
  try {
    return json ? str((JSON.parse(json) as Record<string, unknown>).nota) : '';
  } catch {
    return '';
  }
};

const toAction = (o: Record<string, unknown>): JarvisAction | null => {
  const acao = str(o.acao);
  const needs = <T>(value: string, action: T): T | null =>
    value ? action : null;
  switch (acao) {
    case 'responder':
      return needs(str(o.texto), {acao, texto: str(o.texto)});
    case 'anotar':
    case 'guardar':
      return needs(str(o.texto), {acao, texto: str(o.texto)});
    case 'apagar_nota':
      return needs(str(o.numero), {acao, numero: str(o.numero)});
    case 'abrir_app':
      return needs(str(o.app), {acao, app: str(o.app)});
    case 'abrir_site':
      return needs(str(o.url), {
        acao,
        url: str(o.url),
        ...(str(o.app) ? {app: str(o.app)} : {}),
      });
    case 'tocar':
      return needs(str(o.alvo), {acao, alvo: str(o.alvo)});
    case 'digitar':
      return needs(str(o.texto), {
        acao,
        texto: str(o.texto),
        ...(str(o.alvo) ? {alvo: str(o.alvo)} : {}),
      });
    case 'rolar':
      return {acao, direcao: str(o.direcao) === 'cima' ? 'cima' : 'baixo'};
    case 'enter':
    case 'voltar':
    case 'inicio':
    case 'ler_tela':
    case 'ler_pagina':
      return {acao};
    case 'sistema': {
      const comando = SYSTEM_COMMANDS.find(c => c === str(o.comando));
      return comando
        ? {acao, comando, ...(str(o.valor) ? {valor: str(o.valor)} : {})}
        : null;
    }
    default:
      return null;
  }
};

/**
 * Reads a step. An engine that ignores the grammar may answer in plain text,
 * which counts as the answer; broken JSON gives null.
 */
export const parseAction = (raw: string): JarvisAction | null => {
  const clean = stripThinking(raw)
    .replace(/```(?:json)?/gi, '')
    .trim();
  const json = firstObject(clean);
  if (!json) {
    return clean && !clean.includes('{')
      ? {acao: 'responder', texto: clean}
      : null;
  }
  try {
    return toAction(JSON.parse(json) as Record<string, unknown>);
  } catch {
    return null;
  }
};

const readObject = (raw: string): Record<string, unknown> => {
  try {
    return JSON.parse(firstObject(stripThinking(raw)) ?? '{}') as Record<
      string,
      unknown
    >;
  } catch {
    return {};
  }
};

const readStages = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(str).filter(Boolean).slice(0, 8) : [];

export interface Plan {
  goal: string;
  wantsAnswer: boolean;
  stages: string[];
}

export const parsePlan = (raw: string): Plan | null => {
  const {acao, entendi, responder_no_fim: answer, etapas} = readObject(raw);
  const stages = acao === 'planejar' ? readStages(etapas) : [];
  return stages.length > 0
    ? {goal: str(entendi), wantsAnswer: answer !== 'nao', stages}
    : null;
};

/** The person wants to go on with the order that stopped. */
export const parseResume = (raw: string): boolean =>
  readObject(raw).acao === 'continuar';

/** The part of a stage turn that is about the stages themselves. */
export const parseStage = (
  raw: string,
): {
  fits: boolean;
  stages: string[];
  keepRest: boolean;
  finished: boolean;
} => {
  const {encaixa, etapas, resto, terminou} = readObject(raw);
  return {
    fits: encaixa !== 'nao',
    stages: readStages(etapas),
    keepRest: resto === 'manter',
    finished: terminou === 'sim',
  };
};

/** The steps of a "varios" answer, or null when it is anything else. */
export const parseSequence = (raw: string): AndroidAction[] | null => {
  const json = firstObject(stripThinking(raw));
  try {
    const {acao, passos} = JSON.parse(json ?? '') as Record<string, unknown>;
    if (acao !== 'varios' || !Array.isArray(passos)) {
      return null;
    }
    const steps = passos
      .slice(0, MAX_SEQUENCE)
      .map(o => (o && typeof o === 'object' ? toAction(o) : null));
    // Up to the first one that makes no sense: the rest counted on it.
    const bad = steps.findIndex(action => !isAndroidAction(action));
    const good = (bad < 0 ? steps : steps.slice(0, bad)) as AndroidAction[];
    return good.length > 0 ? good : null;
  } catch {
    return null;
  }
};

const ANSWER_START =
  /^\s*\{(?:\s*"(?:vejo|encaixa)"\s*:\s*"(?:[^"\\]|\\.)*"\s*,)*\s*"acao"\s*:\s*"responder"\s*,\s*"texto"\s*:\s*"/;

/** What can be spoken so far of an answer still being written. */
export const partialAnswer = (raw: string): string => {
  const start = ANSWER_START.exec(raw);
  if (!start) {
    return '';
  }
  let body = '';
  for (let i = start[0].length; i < raw.length; i++) {
    const char = raw[i]!;
    if (char === '"') {
      break;
    }
    if (char !== '\\') {
      body += char;
      continue;
    }
    const length = raw[i + 1] === 'u' ? 6 : 2;
    const escape = raw.slice(i, i + length);
    if (escape.length < length) {
      break;
    }
    try {
      body += JSON.parse(`"${escape}"`) as string;
    } catch {
      break;
    }
    i += length - 1;
  }
  return body;
};

/** Removes what a voice should not read aloud. */
export const speakable = (text_: string): string =>
  text_
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>|]+/g, '')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '');
