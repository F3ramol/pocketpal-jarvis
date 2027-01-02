import {toAction} from '../core/protocol';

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
  pergunta: string;
}

export interface Recipe {
  nome: string;
  descricao: string;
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
/** The other kinds of order the model chooses from. */
const RESERVED =
  /^(conversar|pensar|pesquisar|fazer|ver|calcular|anotar|apagar|perguntar|continuar)$/;

const ACCENTS: Record<string, string> = {
  a: '[aáàâã]',
  e: '[eéê]',
  i: '[ií]',
  o: '[oóôõ]',
  u: '[uúü]',
  c: '[cç]',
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
        if (!fields[part]) {
          throw new Error(`campo desconhecido: ${part}`);
        }
        names.push(part);
        return `(?<${part}>[^\\n]+)`;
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
    return toAction(step) !== null;
  }
  return ['perguntar', 'enviar', 'campo_com', 'campo_sem'].some(
    key => key in step,
  );
};

const toRecipe = (raw: unknown, terms: Record<string, string>): Recipe => {
  if (!isObject(raw) || !isObject(raw.campos)) {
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
  const acts = passos.findIndex(step => 'enviar' in step);
  if (acts >= 0 && (asks < 0 || asks > acts)) {
    throw new Error(`${nome}: enviar precisa perguntar antes`);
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
    campos[key] = {pergunta: field.pergunta};
  }
  return {
    nome,
    descricao,
    feito,
    campos,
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

export const recipeNamed = (name: string): Recipe | undefined =>
  book.receitas.find(recipe => recipe.nome === name);

const callLine = (recipe: Recipe, values: Record<string, string>): string => {
  const fields = Object.keys(recipe.campos).map(key => values[key] || '?');
  while (fields.at(-1) === '?') {
    fields.pop();
  }
  return `${recipe.nome} ${fields.join(' | ')}`.trim();
};

export const recipeAction = ({recipe, values}: RecipeCall): string =>
  callLine(recipe, values);

/** The lines of the model's manual that teach it the recipes. */
export const recipePrompt = (): string =>
  book.receitas.map(({nome, descricao}) => `${nome}: ${descricao}`).join('\n');
