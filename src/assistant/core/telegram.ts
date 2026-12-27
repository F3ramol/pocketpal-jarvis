import {SYSTEM_COMMANDS, toAction, type AndroidAction} from './protocol';

/**
 * What the model writes when it chooses: one word, or one short line like
 * "tocar 3; fim". A grammar holds only these. Whatever takes thinking (a plan,
 * an answer, the words of a search) is written freely and read leniently: a
 * forced format helps a small model to choose, and hurts it when it reasons.
 */

/** Steps in one line. More, and it would be guessing screens ahead. */
const MAX_SEQUENCE = 6;
const MAX_STAGES = 6;
/** In a plan ">" separates the stages; in a step ";" separates the actions. */
const WORD = '[^\\n;>|]';

const COMMON_RULES = [
  'words ::= [^ \\n;>|] [^\\n;>|]{0,119}',
  'sentence ::= [^ \\n] [^\\n]*',
  `stage ::= [^ \\n;>|] ${WORD}{0,69}`,
  `stages ::= stage (" > " stage){0,${MAX_STAGES - 1}}`,
];

/** Rules that nothing refers to are left out: the engine reads them all. */
const grammar = (options: string[], rules: string[] = []): string => {
  const all = [...rules, ...COMMON_RULES];
  const used = new Set<string>();
  const collect = (text: string) => {
    for (const rule of all) {
      const name = rule.slice(0, rule.indexOf(' '));
      if (!used.has(rule) && new RegExp(`\\b${name}\\b`).test(text)) {
        used.add(rule);
        collect(rule.slice(rule.indexOf('::=')));
      }
    }
  };
  collect(options.join(' '));
  return [
    `root ::= ${options.join(' | ')}`,
    ...all.filter(rule => used.has(rule)),
  ].join('\n');
};

/** One of these words and nothing else. */
export const wordGrammar = (words: readonly string[]): string =>
  `root ::= ${words.map(word => `"${word}"`).join(' | ')}`;

/**
 * What can be done on this screen. `targets` are the items really on it, so a
 * number that does not exist cannot be written; which one is up to the model.
 */
export const actGrammar = ({
  canChange = false,
  canAnswer = false,
  canSkip = true,
  canLook = true,
  canAsk = false,
  web = true,
  targets = [],
  fields = [],
}: {
  canChange?: boolean;
  canAnswer?: boolean;
  /** Something shows the stage is done: only then may it say so. */
  canSkip?: boolean;
  /** Off when the whole screen is already there: looking again does nothing. */
  canLook?: boolean;
  /** Somebody can answer a question right now. */
  canAsk?: boolean;
  /** Off, no sites. */
  web?: boolean;
  targets?: string[];
  fields?: string[];
} = {}): string => {
  const anyOf = (values: string[]) =>
    values.map(value => `"${value}"`).join(' | ');
  return grammar(
    [
      `first ("; " next){0,${MAX_SEQUENCE - 1}} "; fim"?`,
      ...(canSkip ? ['"fim"'] : []),
      ...(canLook ? ['"olhar"'] : []),
      ...(canAsk ? ['"perguntar " sentence'] : []),
      '"pesquisar " words',
      '"anotar " words',
      ...(canAnswer ? ['"falar " sentence'] : []),
      ...(canChange ? ['"antes " stages', '"trocar " stages'] : []),
    ],
    [
      `first ::= "tocar " ${targets.length > 0 ? 'target' : 'words'}${
        fields.length > 0 ? ' | "digitar " box ": " words' : ''
      } | "digitar " words | common`,
      // After the first step the numbers belong to a screen that is gone.
      'next ::= "tocar " [^ 0-9\\n;>|] [^\\n;>|]{0,79} | "digitar " words | common',
      `target ::= ${anyOf(targets)}`,
      `box ::= ${anyOf(fields)}`,
      `common ::= "abrir " words${
        web ? ' | "site " words (" | " words)?' : ''
      } | "enter" | "rolar baixo" | "rolar cima" | "voltar" | "inicio" | "ler" | "sistema " system`,
      `system ::= ${anyOf(SYSTEM_COMMANDS.filter(c => c !== 'timer' && c !== 'alarme'))} | "timer " [0-9]{1,5} | "alarme " [0-9]{1,2} ":" [0-9] [0-9]`,
    ],
  );
};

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

const after = (line: string, command: string): string | null =>
  line === command || line.startsWith(`${command} `)
    ? line.slice(command.length).trim()
    : null;

const listOf = (text: string): string[] =>
  text
    .split('>')
    .map(stage => stage.trim())
    .filter(Boolean)
    .slice(0, MAX_STAGES);

export interface Plan {
  /** The person asked to be told something found on the phone. */
  wantsAnswer: boolean;
  stages: string[];
}

const withoutThoughts = (raw: string): string =>
  raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/```\w*/g, '');

/** What models put around the steps of a list, or before it. */
const BULLET =
  /^(?:[-*•–]|\(?\d{1,2}[.):-]|(?:etapa|passo) \d+\s*[.:)–-]?)\s*/i;

/** The stages of a plan written as the model likes: a list, or "a > b". */
export const parseStages = (raw: string): string[] =>
  withoutThoughts(raw)
    .split(/\n|\s>\s/)
    .map(line =>
      line
        .trim()
        .replace(BULLET, '')
        // The kind of order, copied from the conversation.
        .replace(/^fazer:? (?=\S+[aeio]r )/i, '')
        .replace(/[*_`"]+/g, '')
        .replace(/[.;,]+$/, '')
        .trim(),
    )
    .filter(line => line && !line.endsWith(':'))
    .map(line => line.slice(0, 90))
    .slice(0, MAX_STAGES);

/** Everything written, as one text to be spoken. */
export const parseText = (raw: string): string =>
  withoutThoughts(raw)
    .replace(/\s*\n+\s*/g, ' ')
    .trim();

/** New stages: before the ones ahead, or in their place. */
export const parseChange = (
  raw: string,
): {stages: string[]; keep: boolean} | null => {
  const line = lineOf(raw);
  const before = after(line, 'antes');
  const stages = listOf(before ?? after(line, 'trocar') ?? '');
  return stages.length > 0 ? {stages, keep: before !== null} : null;
};

const parseStep = (step: string): AndroidAction | null => {
  const [, command = '', rest = ''] = /^(\S+)\s*(.*)$/.exec(step) ?? [];
  switch (command) {
    case 'tocar':
      return toAction({acao: 'tocar', alvo: rest});
    case 'digitar': {
      const [, alvo, texto] = /^(\d+): (.+)$/.exec(rest) ?? [];
      return toAction({acao: 'digitar', texto: texto ?? rest, alvo});
    }
    case 'abrir':
      return toAction({acao: 'abrir_app', app: rest});
    case 'site': {
      const [url, app] = rest.split('|').map(part => part.trim());
      return toAction({acao: 'abrir_site', url, app});
    }
    case 'rolar':
      return toAction({acao: 'rolar', direcao: rest});
    case 'enter':
    case 'voltar':
    case 'inicio':
      return toAction({acao: command});
    case 'olhar':
      return toAction({acao: 'ler_tela'});
    case 'ler':
      return toAction({acao: 'ler_pagina'});
    case 'sistema': {
      const [comando, valor] = rest.split(' ');
      return toAction({acao: 'sistema', comando, valor});
    }
    default:
      return null;
  }
};

export interface Steps {
  actions: AndroidAction[];
  /** The line says that these steps complete the stage. */
  finished: boolean;
}

/** The steps of a line; "fim" alone has none. Null when it is no such line. */
export const parseSteps = (raw: string): Steps | null => {
  const parts = lineOf(raw)
    .split(';')
    .map(part => part.trim())
    .filter(Boolean);
  const end = parts.indexOf('fim');
  const steps = (end < 0 ? parts : parts.slice(0, end))
    .slice(0, MAX_SEQUENCE)
    .map(parseStep);
  // Up to the first one that makes no sense: the rest counted on it.
  const bad = steps.indexOf(null);
  const actions = (bad < 0 ? steps : steps.slice(0, bad)) as AndroidAction[];
  return actions.length > 0 || end === 0
    ? {actions, finished: end >= 0 && bad < 0}
    : null;
};

export type Command = {
  kind: 'falar' | 'pesquisar' | 'anotar' | 'perguntar';
  text: string;
};

/** The commands that touch no screen. */
export const parseCommand = (raw: string): Command | null => {
  const line = lineOf(raw);
  for (const kind of ['falar', 'pesquisar', 'anotar', 'perguntar'] as const) {
    const text = after(line, kind);
    if (text) {
      return {kind, text};
    }
  }
  return null;
};
