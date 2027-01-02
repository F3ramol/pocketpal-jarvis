import {tr} from '../core/lang';
import {normalize} from '../core/text';

import {bestLines} from './web';

/**
 * Looking things up in the Wikipedia on the phone. The code does the careful
 * part: it searches with the whole question and with its main words, puts an
 * article whose title is what was asked first, and reads the best few. The
 * model only gets the lines that answer, so a small one rarely misses.
 */

export interface WikiHit {
  title: string;
  path: string;
  snippet: string;
}

export interface WikiTools {
  /** Articles with these words inside, the best first. */
  search: (words: string, max: number) => Promise<WikiHit[]>;
  /** Articles whose title looks like these words. */
  suggest: (words: string, max: number) => Promise<WikiHit[]>;
  /** One article as plain text, by path or exact title; null when none. */
  read: (pathOrTitle: string) => Promise<{title: string; text: string} | null>;
}

const FOUND = 8;
const READ = 3;
const INTRO_CHARS = 700;
export const WIKI_CHARS = 2200;
export const ARTICLE_CHARS = 2600;

/** Words that say nothing about what is being asked. */
const EMPTY = new Set(
  (
    'a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela ' +
    'pelos pelas para pra com sem sobre entre ate e ou que qual quais quem quando ' +
    'onde como porque por que quanto quanta quantos quantas e foi era sao ser ' +
    'esta estao tem ter teve tinha me te se lhe eu voce ele ela eles elas isso ' +
    'isto aquilo esse essa este esta ai aqui la ja nao sim mais menos muito ' +
    'muita bem mal diga fala fale explique explica conte conta sabe saber quero ' +
    'queria gostaria pesquise pesquisa procure busque wikipedia jarvis ' +
    // English, for the English app and English Wikipedias.
    'the an of in on at by for to from with without about is are was were be ' +
    'been has have had do does did what which who whom whose when where why how ' +
    'much many tell me you your i it its this that these those please search ' +
    'look up find know explain'
  ).split(' '),
);

/** The words that carry the question, in the order they were said. */
export const keyWords = (question: string): string =>
  question
    .split(/\s+/)
    .filter(word => {
      const plain = normalize(word);
      return plain.length > 0 && !EMPTY.has(plain);
    })
    .join(' ')
    .replace(/[?!.,;:]+/g, '')
    .trim();

const same = (a: string, b: string) => normalize(a) === normalize(b);

/** Whether the question names this article: "Brasil", "Dom Pedro II". */
const named = (question: string, title: string): boolean => {
  const plain = ` ${normalize(question)} `;
  const name = normalize(title.replace(/\s*\(.*\)$/, ''));
  return name.length > 2 && plain.includes(` ${name} `);
};

/**
 * Both searches at once, then one list: an article named in the question
 * first, then those both searches found, then the rest in their order.
 */
export const findArticles = async (
  question: string,
  tools: WikiTools,
): Promise<WikiHit[]> => {
  const words = keyWords(question) || question;
  const [whole, main, titles] = await Promise.all([
    tools.search(question, FOUND).catch(() => [] as WikiHit[]),
    words === question
      ? Promise.resolve([] as WikiHit[])
      : tools.search(words, FOUND).catch(() => [] as WikiHit[]),
    tools.suggest(words, FOUND).catch(() => [] as WikiHit[]),
  ]);
  const score = new Map<string, {hit: WikiHit; score: number}>();
  const add = (list: WikiHit[], weight: number) =>
    list.forEach((hit, index) => {
      const key = normalize(hit.title);
      const entry = score.get(key) ?? {hit, score: 0};
      entry.score += weight * (FOUND - index);
      if (!entry.hit.snippet && hit.snippet) {
        entry.hit = hit;
      }
      score.set(key, entry);
    });
  add(main, 3);
  add(whole, 2);
  add(titles, 1);
  for (const entry of score.values()) {
    if (same(entry.hit.title, words) || named(question, entry.hit.title)) {
      entry.score += 100 + entry.hit.title.length;
    }
  }
  return [...score.values()]
    .sort((a, b) => b.score - a.score)
    .map(({hit}) => hit);
};

/** The opening of an article: what it is, in a few sentences. */
const intro = (text: string): string => {
  const lines: string[] = [];
  let room = INTRO_CHARS;
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) {
      if (lines.length > 0) {
        break;
      }
      continue;
    }
    if (line.length < 40 && lines.length === 0) {
      continue;
    }
    lines.push(line.length > room ? `${line.slice(0, room)}…` : line);
    room -= line.length;
    if (room <= 0) {
      break;
    }
  }
  return lines.join(' ');
};

/** The opening, then the lines most about what was asked. */
const passages = (question: string, text: string, limit: number): string[] => {
  const opening = intro(text);
  const rest = bestLines(
    question,
    [text.replace(/^## .*$/gm, '')],
    Math.max(0, limit - opening.length),
  ).filter(line => !opening.includes(line.replace(/…$/, '')));
  return [opening, ...rest].filter(Boolean);
};

/** What the model reads after a search. */
export const lookUp = async (
  question: string,
  tools: WikiTools,
): Promise<string> => {
  let found: WikiHit[];
  try {
    found = await findArticles(question, tools);
  } catch (error) {
    return `${tr('A Wikipédia do celular falhou', 'The Wikipedia on the phone failed')}: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (found.length === 0) {
    return tr(
      `A Wikipédia do celular não achou nada para "${question}". Tente outras palavras, o nome mais comum da coisa, ou a internet.`,
      `The Wikipedia on the phone found nothing for "${question}". Try other words, the most common name of the thing, or the internet.`,
    );
  }
  const read = (
    await Promise.all(
      found.slice(0, READ).map(hit =>
        tools
          .read(hit.path)
          .then(article => article ?? null)
          .catch(() => null),
      ),
    )
  ).filter(
    (article): article is {title: string; text: string} => article !== null,
  );
  const share = Math.floor(WIKI_CHARS / Math.max(1, read.length));
  const parts = read.map(({title, text}, index) =>
    [
      `[${title}]`,
      ...passages(question, text, index === 0 ? share * 1.5 : share * 0.75).map(
        line => `- ${line}`,
      ),
    ].join('\n'),
  );
  // Whatever could not be read still says something by its snippet.
  const others = found
    .slice(read.length === 0 ? 0 : READ)
    .slice(0, 5)
    .map(hit => (hit.snippet ? `${hit.title}: ${hit.snippet}` : hit.title));
  return [
    `${tr('Wikipédia do celular para', 'Wikipedia on the phone for')} "${question}":`,
    ...parts,
    others.length
      ? `${tr('Outros artigos', 'Other articles')}: ${others.join(' | ')}`
      : '',
    tr(
      'Se não respondeu, leia um artigo com wiki_read(title, topic) ou pesquise com outras palavras.',
      'If this did not answer, read an article with wiki_read(title, topic) or search with other words.',
    ),
  ]
    .filter(Boolean)
    .join('\n');
};

/** One article, the parts about `topic` when given. */
export const readArticle = async (
  title: string,
  topic: string,
  tools: WikiTools,
): Promise<string> => {
  try {
    let article = await tools.read(title);
    if (!article) {
      const [best] = await findArticles(title, tools);
      article = best ? await tools.read(best.path) : null;
    }
    if (!article) {
      return tr(
        `Não há artigo "${title}" na Wikipédia do celular. Pesquise com wiki_search.`,
        `There is no article "${title}" in the Wikipedia on the phone. Search with wiki_search.`,
      );
    }
    const lines = passages(topic || title, article.text, ARTICLE_CHARS);
    return [
      `${tr('Artigo', 'Article')} [${article.title}]:`,
      ...lines.map(line => `- ${line}`),
    ].join('\n');
  } catch (error) {
    return `${tr('A Wikipédia do celular falhou', 'The Wikipedia on the phone failed')}: ${error instanceof Error ? error.message : String(error)}`;
  }
};
