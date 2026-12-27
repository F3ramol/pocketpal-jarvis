import {spokenDate} from '../core/commands';
import {parseText} from '../core/telegram';
import {normalize} from '../core/text';
import {
  bestLine,
  bestLines,
  inventedNumbers,
  isOverLimit,
  likelyLine,
  readSource,
  searchWeb,
  type Source,
} from '../search/web';

import {sayManual, thinkManual} from './manuals';
import {clip, message, type Message, type Mind} from './turn';

/** What the model reads of everything that was found. */
const FACT_CHARS = 1100;
const SAY_TOKENS = 160;
/** Results opened when their summaries do not answer. */
const PAGES = 2;

const isMiss = (text: string): boolean =>
  /^(?:eu )?nao (?:achei|encontrei|esta no|ha (?:nada|informac))/.test(
    normalize(text),
  );

/**
 * What a small model adds around an answer: the names of the parts of the
 * question, and lines of its own instructions, copied.
 */
const cleanAnswer = (raw: string): string => {
  const manual = normalize(sayManual);
  return parseText(
    raw
      .split('\n')
      .map(line =>
        line.replace(/^\s*(?:achado|resposta|pergunta|jarvis)\s*:\s*/i, ''),
      )
      .filter(line => {
        const plain = normalize(line);
        return plain && !(plain.length > 25 && manual.includes(plain));
      })
      .join('\n'),
  );
};

/**
 * The voice: a question and a few facts in, a sentence out. Null when the
 * facts do not answer. A number that is not among them is never spoken; the
 * strong model is called only after the fast one made one up.
 */
export const sayFrom = async (
  mind: Mind,
  question: string,
  facts: readonly string[],
  /**
   * The conversation to go on in, and which grows with this: with only one
   * model, another one would make it read everything again afterwards.
   */
  thread?: Message[],
): Promise<string | null> => {
  if (facts.length === 0) {
    return null;
  }
  const found = facts.map(line => `- ${line}`).join('\n');
  const request = `Hoje é ${spokenDate(new Date())}.\nPergunta: ${clip(question, 300)}\nAchado:\n${found}`;
  let warning = '';
  for (const who of ['fast', 'strong'] as const) {
    const asked = thread
      ? message('user', `${sayManual}\n\n${request}${warning}`)
      : message('user', request + warning);
    const text = cleanAnswer(
      await mind.ask(
        thread ? [...thread, asked] : [message('system', sayManual), asked],
        {limit: SAY_TOKENS, who},
      ),
    );
    thread?.push(asked, message('assistant', text || 'não achei'));
    if (!text || isMiss(text)) {
      return null;
    }
    const wrong = inventedNumbers(text, request);
    if (wrong.length === 0) {
      return text;
    }
    warning = `\nCuidado: ${wrong.join(', ')} não está no que foi achado.`;
  }
  // It keeps changing the number, so the source speaks for itself.
  const best = bestLine(question, facts);
  return best ? `Achei isto: ${best}` : null;
};

export interface ResearchTools {
  search: typeof searchWeb;
  read: typeof readSource;
}

export interface Finding {
  text: string;
  found: boolean;
}

export interface LookUpOptions {
  mind: Mind;
  signal: AbortSignal;
  /** Off, the answer comes from what the strong model learned. */
  web: boolean;
  /** Spoken as it is written, when nothing else has to be done with it. */
  aloud?: boolean;
  onLog?: (line: string) => void;
  tools?: ResearchTools;
  /** See `sayFrom`. */
  thread?: Message[];
}

/** What a model knows by itself. It may be wrong, so it says where it is from. */
const recall = async (
  question: string,
  opening: string,
  {mind, aloud}: LookUpOptions,
): Promise<Finding> => {
  const text = parseText(
    await mind.ask(
      [
        message('system', thinkManual),
        message(
          'user',
          `Hoje é ${spokenDate(new Date())}. Responda só com o que você sabe, em até três frases.\nPergunta: ${clip(question, 300)}`,
        ),
      ],
      {who: 'strong', aloud, opening},
    ),
  );
  return {text: text && opening + text, found: text !== ''};
};

/** Code searches, picks the lines that matter and opens pages if needed. */
export const lookUp = async (
  query: string,
  question: string,
  options: LookUpOptions,
): Promise<Finding> => {
  const {
    mind,
    signal,
    web,
    onLog,
    thread,
    tools = {search: searchWeb, read: readSource},
  } = options;
  if (!web) {
    return recall(question, 'De memória, sem internet: ', options);
  }
  const missed = (text: string): Finding => ({text, found: false});
  let sources: Source[];
  try {
    sources = await tools.search(query, signal);
  } catch (error) {
    if (signal.aborted) {
      return missed('');
    }
    onLog?.(`Busca falhou: ${String(error)}`);
    if (mind.two) {
      return recall(question, 'Não consegui pesquisar. De memória: ', options);
    }
    return missed(
      isOverLimit(error)
        ? 'O buscador grátis chegou ao limite por agora. Tente mais tarde.'
        : 'Não consegui pesquisar agora. Veja se a internet está ligada.',
    );
  }
  onLog?.(
    `Busca "${query}": ${sources.map(({url}) => url).join(' ') || 'nada'}`,
  );
  const about = `${query} ${question}`;
  const answerFrom = async (texts: string[]) =>
    signal.aborted
      ? null
      : sayFrom(mind, question, bestLines(about, texts, FACT_CHARS), thread);
  const summaries = sources.map(({title, text}) =>
    text ? `${title}: ${text}` : title,
  );
  const read = [...summaries];
  let answer = await answerFrom(summaries);
  if (!answer && sources.length > 0 && !signal.aborted) {
    const pages = await Promise.all(
      sources
        .slice(0, PAGES)
        .map(source => tools.read(source, signal).catch(() => source)),
    );
    read.push(...pages.map(({text}) => text));
    answer = await answerFrom(pages.map(({text}) => text));
  }
  if (!answer && !signal.aborted) {
    const line = likelyLine(question, read);
    answer = line && `Achei isto: ${line}`;
  }
  return answer
    ? {text: answer, found: true}
    : missed(`Pesquisei ${query}, mas não achei uma resposta segura.`);
};
