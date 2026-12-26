import {isAndroidAction, parseAction} from '../core/protocol';

import builtIn from './receitas.json';

/**
 * A recipe is data: which sentences ask for it, what it needs to know and the
 * steps. The model only fills the fields; the code walks the steps. New ones
 * reach the phone by updating receitas.json, without a new APK.
 */
export type Step =
  /** Asks aloud; only a yes goes on. */
  | {perguntar: string}
  | {abrir: string; pacotes?: string[]}
  | {musica: string; pacotes: string[]}
  /** Calls a number. Needs a `perguntar` before it. */
  | {ligar: string}
  /** Taps a sending button. Needs a `perguntar` before it. */
  | {enviar: string}
  /** Waits until a text field holds, or no longer holds, this text. */
  | {campo_com: string}
  | {campo_sem: string}
  /** Any action of the model's own protocol. */
  | ({acao: string} & Partial<
      Record<
        'app' | 'url' | 'alvo' | 'texto' | 'direcao' | 'comando' | 'valor',
        string
      >
    >);

export interface Field {
  tipo: 'texto' | 'contato';
  pergunta: string;
}

export interface Recipe {
  nome: string;
  descricao: string;
  exemplo: Record<string, string>;
  campos: Record<string, Field>;
  frases: RegExp[];
  passos: Step[];
  feito: string;
}

export interface RecipeCall {
  recipe: Recipe;
  values: Record<string, string>;
}

export interface RecipeBook {
  versao: number;
  receitas: Recipe[];
}

/** More than this would make the model's prompt long, and it slow. */
const MAX_RECIPES = 20;
const RESERVED =
  /^(responder|abrir_app|abrir_site|tocar|digitar|enter|rolar|voltar|inicio|ler_tela|ler_pagina|planejar|sistema|anotar|guardar|apagar_nota|varios)$/;

const ACCENTS: Record<string, string> = {
  a: '[aáàâã]',
  e: '[eéê]',
  i: '[ií]',
  o: '[oóôõ]',
  u: '[uúü]',
  c: '[cç]',
};

/** A contact's name ends where the rest of the sentence begins. */
const CAPTURE: Record<Field['tipo'], string> = {
  contato:
    '((?:(?![\\s,]+(?:no|na|pelo|pela|via|que|dizendo|falando|escrito|com)\\s)[^\\n])+?)',
  texto: '([^\\n]+)',
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const compile = (
  phrase: string,
  terms: Record<string, string>,
  fields: Record<string, Field>,
): RegExp => {
  const expanded = phrase.replace(/<(\w+)>/g, (_, name: string) => {
    if (!terms[name]) {
      throw new Error(`termo desconhecido: ${name}`);
    }
    return terms[name]!;
  });
  const names: string[] = [];
  const source = expanded
    .split(/\{(\w+)\}/)
    .map((part, i) => {
      if (i % 2 === 1) {
        const field = fields[part];
        if (!field) {
          throw new Error(`campo desconhecido: ${part}`);
        }
        names.push(part);
        return `(?<${part}>${CAPTURE[field.tipo].slice(1)}`;
      }
      return part
        .replace(/\[[^\]]*\]|[aeiouc]/g, m => ACCENTS[m] ?? m)
        .replace(/ \?/g, '[\\s,]*')
        .replace(/ /g, '[\\s,:]+');
    })
    .join('');
  if (names.length === 0) {
    throw new Error('frase sem campo');
  }
  return new RegExp(`^${source}$`, 'i');
};

const isStep = (step: unknown): step is Step => {
  if (!isObject(step)) {
    return false;
  }
  const strings = Object.entries(step).every(([key, value]) =>
    key === 'pacotes'
      ? Array.isArray(value) && value.every(v => typeof v === 'string')
      : typeof value === 'string',
  );
  if (!strings) {
    return false;
  }
  if ('abrir' in step) {
    return String(step.abrir).startsWith('https://');
  }
  if ('musica' in step) {
    return Array.isArray(step.pacotes);
  }
  if ('acao' in step) {
    return isAndroidAction(parseAction(JSON.stringify(step)));
  }
  return ['perguntar', 'ligar', 'enviar', 'campo_com', 'campo_sem'].some(
    key => key in step,
  );
};

const toRecipe = (raw: unknown, terms: Record<string, string>): Recipe => {
  if (!isObject(raw) || !isObject(raw.campos) || !isObject(raw.exemplo)) {
    throw new Error('receita incompleta');
  }
  const {nome, descricao, feito, frases, passos} = raw;
  if (
    typeof nome !== 'string' ||
    !/^[a-z][a-z_]{2,30}$/.test(nome) ||
    RESERVED.test(nome) ||
    typeof descricao !== 'string' ||
    typeof feito !== 'string' ||
    !Array.isArray(frases) ||
    !Array.isArray(passos) ||
    passos.length === 0 ||
    !passos.every(isStep)
  ) {
    throw new Error(`receita inválida: ${String(nome)}`);
  }
  const asks = passos.findIndex(step => 'perguntar' in step);
  const acts = passos.findIndex(step => 'enviar' in step || 'ligar' in step);
  if (acts >= 0 && (asks < 0 || asks > acts)) {
    throw new Error(`${nome}: enviar e ligar precisam perguntar antes`);
  }
  const campos: Record<string, Field> = {};
  for (const [key, field] of Object.entries(raw.campos)) {
    if (
      !/^[a-z]+$/.test(key) ||
      key === 'acao' ||
      !isObject(field) ||
      typeof field.pergunta !== 'string'
    ) {
      throw new Error(`${nome}: campo inválido`);
    }
    campos[key] = {
      tipo: field.tipo === 'contato' ? 'contato' : 'texto',
      pergunta: field.pergunta,
    };
  }
  return {
    nome,
    descricao,
    feito,
    campos,
    exemplo: raw.exemplo as Record<string, string>,
    frases: frases.map(phrase => compile(String(phrase), terms, campos)),
    passos,
  };
};

/** Throws when anything in the file is wrong, so a bad update changes nothing. */
export const parseRecipeBook = (raw: unknown): RecipeBook => {
  if (
    !isObject(raw) ||
    typeof raw.versao !== 'number' ||
    !Array.isArray(raw.receitas) ||
    raw.receitas.length > MAX_RECIPES
  ) {
    throw new Error('arquivo de receitas inválido');
  }
  const terms = isObject(raw.termos)
    ? (raw.termos as Record<string, string>)
    : {};
  return {
    versao: raw.versao,
    receitas: raw.receitas.map(recipe => toRecipe(recipe, terms)),
  };
};

const shipped = parseRecipeBook(builtIn);
let book = shipped;

export const recipeBook = (): RecipeBook => book;

/** Uses a downloaded file, unless the app itself ships a newer one. */
export const applyDownloadedRecipes = (json: string): void => {
  book = shipped;
  if (!json) {
    return;
  }
  try {
    const downloaded = parseRecipeBook(JSON.parse(json));
    if (downloaded.versao > shipped.versao) {
      book = downloaded;
    }
  } catch (error) {
    console.warn('[jarvis] downloaded recipes ignored:', error);
  }
};

/** The recipe a sentence asks for in so many words, without the model. */
export const matchRecipe = (order: string): RecipeCall | null => {
  const text = order.normalize('NFC');
  for (const recipe of book.receitas) {
    for (const phrase of recipe.frases) {
      const groups = phrase.exec(text)?.groups;
      if (groups) {
        const values: Record<string, string> = {};
        for (const [key, value] of Object.entries(groups)) {
          values[key] = (value ?? '').replace(/^[\s,:]+|[\s,:]+$/g, '');
        }
        return {recipe, values};
      }
    }
  }
  return null;
};

/** The model's {"acao":"<recipe>", ...}. */
export const parseRecipeCall = (raw: string): RecipeCall | null => {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) {
    return null;
  }
  try {
    const call = JSON.parse(raw.slice(start, end + 1)) as Record<
      string,
      unknown
    >;
    const recipe = book.receitas.find(r => r.nome === call.acao);
    if (!recipe) {
      return null;
    }
    const values: Record<string, string> = {};
    for (const key of Object.keys(recipe.campos)) {
      if (typeof call[key] === 'string') {
        values[key] = (call[key] as string).trim();
      }
    }
    return {recipe, values};
  } catch {
    return null;
  }
};

export const recipeAction = ({recipe, values}: RecipeCall): string =>
  JSON.stringify({acao: recipe.nome, ...values});

/** The lines of the model's prompt that teach it the recipes. */
export const recipePrompt = (): string =>
  book.receitas
    .map(
      recipe =>
        `${JSON.stringify({acao: recipe.nome, ...recipe.exemplo})} ${recipe.descricao}.`,
    )
    .join('\n');

/** Their part of the grammar. No field is required: a missing one is asked. */
export const recipeSchemas = () =>
  book.receitas.map(recipe => ({
    type: 'object',
    properties: {
      acao: {const: recipe.nome},
      ...Object.fromEntries(
        Object.keys(recipe.campos).map(key => [key, {type: 'string'}]),
      ),
    },
    required: ['acao'],
    additionalProperties: false,
  }));
