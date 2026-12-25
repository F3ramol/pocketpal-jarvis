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
  | {acao: 'abrir_site'; url: string}
  | {acao: 'tocar'; alvo: string}
  | {acao: 'digitar'; texto: string; alvo?: string}
  | {acao: 'enter'}
  | {acao: 'rolar'; direcao: 'baixo' | 'cima'}
  | {acao: 'voltar'}
  | {acao: 'inicio'}
  | {acao: 'ler_tela'}
  | {acao: 'sistema'; comando: SystemCommand; valor?: string};

export type JarvisAction = AndroidAction | {acao: 'responder'; texto: string};

const text = {type: 'string'};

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

/**
 * llama.cpp turns this into a grammar, so even a small model can only write a
 * valid action. "acao" is first, which lets an answer be spoken as it streams.
 */
export const ACTION_SCHEMA = {
  oneOf: [
    variant('responder', {texto: text}),
    variant('abrir_app', {app: text}),
    variant('abrir_site', {url: text}),
    variant('tocar', {alvo: text}),
    variant('digitar', {texto: text, alvo: text}, ['texto']),
    variant('enter'),
    variant('rolar', {direcao: {enum: ['baixo', 'cima']}}),
    variant('voltar'),
    variant('inicio'),
    variant('ler_tela'),
    variant('sistema', {comando: {enum: [...SYSTEM_COMMANDS]}, valor: text}, [
      'comando',
    ]),
  ],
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

const toAction = (o: Record<string, unknown>): JarvisAction | null => {
  const acao = str(o.acao);
  const needs = <T>(value: string, action: T): T | null =>
    value ? action : null;
  switch (acao) {
    case 'responder':
      return needs(str(o.texto), {acao, texto: str(o.texto)});
    case 'abrir_app':
      return needs(str(o.app), {acao, app: str(o.app)});
    case 'abrir_site':
      return needs(str(o.url), {acao, url: str(o.url)});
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

const ANSWER_START = /^\s*\{\s*"acao"\s*:\s*"responder"\s*,\s*"texto"\s*:\s*"/;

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
