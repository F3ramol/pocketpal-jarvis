import {hfUserAgent} from '../../utils/hfUserAgent';
import {fetchJson, fetchText} from '../../services/search/providers/http';
import {lang} from '../core/lang';
import {normalize} from '../core/text';

/** Searching is code's work: it opens no app and the model reads only lines. */

export interface Source {
  title: string;
  url: string;
  text: string;
}

const MAX_RESULTS = 5;
const PAGE_TIMEOUT_MS = 8000;
const MIN_LINE = 4;
const MAX_LINE = 260;

interface WikipediaResponse {
  query?: {
    pages?: Record<string, {index?: number; title: string; extract?: string}>;
  };
}

const wikipedia = async (
  query: string,
  signal: AbortSignal,
): Promise<Source[]> => {
  const data = await fetchJson<WikipediaResponse>(
    `https://${lang()}.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=4&prop=extracts&exintro=1&explaintext=1&exlimit=max&gsrsearch=${encodeURIComponent(query)}`,
    {
      method: 'GET', // Wikipedia turns away programs that do not say what they are.
      headers: {Accept: 'application/json', 'User-Agent': hfUserAgent()},
      signal,
    },
  );
  return Object.values(data.query?.pages ?? {})
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map(({title, extract}) => ({
      title,
      url: `https://${lang()}.wikipedia.org/wiki/${encodeURIComponent(title)}`,
      text: extract ?? '',
    }));
};

interface YouResponse {
  results?: {
    web?: Array<{
      title?: string;
      url?: string;
      description?: string;
      snippets?: string[];
    }>;
  };
}

/**
 * PocketPal's own search that needs no key, asked directly: its adapter keeps
 * only each site's description, and the answer is mostly in the snippets.
 */
const general = async (
  query: string,
  signal: AbortSignal,
): Promise<Source[]> => {
  const data = await fetchJson<YouResponse>(
    `https://api.you.com/v1/agents/search?count=${MAX_RESULTS}&query=${encodeURIComponent(query)}`,
    {
      method: 'GET',
      headers: {Accept: 'application/json', 'User-Agent': hfUserAgent()},
      signal,
    },
    {retryOn429: true},
  );
  return (data.results?.web ?? []).map(
    ({title = '', url = '', description = '', snippets = []}) => ({
      title,
      url,
      text: [description, ...snippets].filter(Boolean).join('\n'),
    }),
  );
};

/** Throws only when no search answered, which mostly means no internet. */
export const searchWeb = async (
  query: string,
  signal: AbortSignal,
): Promise<Source[]> => {
  let failure: unknown = null;
  for (const search of [general, wikipedia]) {
    try {
      const found = await search(query, signal);
      if (found.length > 0) {
        return found;
      }
    } catch (error) {
      // A search that is over its limit says more than the next one failing.
      failure ??= error;
    }
    if (signal.aborted) {
      return [];
    }
  }
  if (failure) {
    throw failure;
  }
  return [];
};

/** The free searches allow so many a day, and count by internet address. */
export const isOverLimit = (error: unknown): boolean =>
  /429|limit/i.test(String(error));

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** The text of a page: no scripts, menus or tags, one block per line. */
export const pageText = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(script|style|noscript|head|nav|header|footer|aside|form|svg)\b[\s\S]*?<\/\1\s*>/gi,
      ' ',
    )
    .replace(
      /<\/?(?:p|div|li|tr|h[1-6]|br|section|article|ul|table)\b[^>]*>/gi,
      '\n',
    )
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) =>
      Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : ' ',
    )
    .replace(/&([a-z]+);/gi, (all, name: string) => ENTITIES[name] ?? all)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[ \n]*/g, '\n')
    .trim();

/** A result opened for more than its summary. Only ordinary web addresses. */
export const readSource = async (
  source: Source,
  signal: AbortSignal,
): Promise<Source> => {
  if (
    !/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:[/?#]|$)/i.test(
      source.url,
    )
  ) {
    return source;
  }
  const html = await fetchText(
    source.url,
    {method: 'GET', headers: {Accept: 'text/html'}, signal},
    PAGE_TIMEOUT_MS,
  );
  return {...source, text: pageText(html)};
};

/** Words that say what is wanted; the beginning is enough: "peso", "pesa". */
const stems = (text: string): string[] => [
  ...new Set(
    normalize(text)
      .split(' ')
      .filter(word => word.length > 2 || /^\d+$/.test(word))
      .map(word => (word.length > 5 ? word.slice(0, 5) : word)),
  ),
];

const sentences = (text: string): string[] =>
  text
    .split(/\n|(?<=[.!?])\s+(?=[\p{Lu}\d"“])/u)
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => line.length >= MIN_LINE)
    .map(line =>
      line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line,
    );

interface Ranked {
  line: string;
  index: number;
  score: number;
}

const rank = (question: string, texts: readonly string[]): Ranked[] => {
  const wanted = stems(question);
  let hitBefore = false;
  return [...new Set(texts.flatMap(sentences))]
    .map((line, index) => {
      const plain = ` ${normalize(line)}`;
      const hits = wanted.filter(stem => plain.includes(` ${stem}`)).length;
      const number = /\d/.test(line);
      // The answer mostly has a number, and a price stands alone in the line
      // below the name of what it is for.
      const score =
        hits > 0 ? hits * 2 + (number ? 1 : 0) : number && hitBefore ? 2 : 0;
      hitBefore = hits > 0;
      return {line, index, score};
    })
    .sort((a, b) => b.score - a.score || a.index - b.index);
};

/**
 * The lines most about the question, in the order they were written. A small
 * model answers well from a few right lines and gets lost in a whole page,
 * which is also slow to read.
 */
export const bestLines = (
  question: string,
  texts: readonly string[],
  limit: number,
): string[] => {
  let room = limit;
  return rank(question, texts)
    .filter(({line}) => {
      room -= line.length + 3;
      return room >= 0;
    })
    .sort((a, b) => a.index - b.index)
    .map(({line}) => line);
};

/** To be read out as it is, when the model keeps getting its number wrong. */
export const bestLine = (question: string, texts: readonly string[]): string =>
  rank(question, texts).find(({line}) => /\d/.test(line))?.line ?? '';

const ASKING =
  /^(?:quant|qual|quais|como|onde|quando|quem|porque|sobre|uma|que|mais)/;

/**
 * The line that answers almost by itself, when a small model says that there
 * is none: it has a number and most of what was asked about.
 */
export const likelyLine = (
  question: string,
  texts: readonly string[],
): string => {
  const wanted = stems(question).filter(
    stem => stem.length > 3 && !ASKING.test(stem),
  );
  const [best] = rank(question, texts)
    .filter(({line}) => /\d/.test(line))
    .map(({line}) => {
      const plain = ` ${normalize(line)}`;
      return {
        line,
        hits: wanted.filter(stem => plain.includes(` ${stem}`)).length,
      };
    })
    .sort((a, b) => b.hits - a.hits);
  return best && best.hits >= 2 && best.hits * 5 >= wanted.length * 3
    ? best.line
    : '';
};

const numbers = (text: string): string[] =>
  (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map(n => n.replace(/[.,]/g, ''));

/** Numbers of an answer that are nowhere in what it was made from. */
export const inventedNumbers = (answer: string, facts: string): string[] => {
  const known = new Set(numbers(facts));
  return numbers(answer).filter(number => !known.has(number));
};
