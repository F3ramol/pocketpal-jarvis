import {normalize} from './text';

/** The likely tokens where the choice was written, as the engine reports them. */
export interface TokenShare {
  tok_str: string;
  prob: number;
}

export interface TokenChoice {
  /** The token as written. */
  content: string;
  probs: readonly TokenShare[];
}

const fits = (word: string, token: string): boolean => {
  const start = normalize(token);
  return start !== '' && normalize(word).startsWith(start);
};

/**
 * How sure a choice was, from 0 to 1: of the chance given to any of the words
 * allowed, the part that went to the one written. A small model cannot tell
 * when it is wrong if asked, but the numbers behind it often do. Null when
 * there is nothing to measure.
 */
export const certainty = (
  chosen: string,
  words: readonly string[],
  shares: readonly TokenShare[],
): number | null => {
  let all = 0;
  let own = 0;
  for (const {tok_str: token, prob} of shares) {
    if (words.some(word => fits(word, token))) {
      all += prob;
      own += fits(chosen, token) ? prob : 0;
    }
  }
  return all > 0 ? own / all : null;
};

export interface Aim {
  sure: number;
  /** The item it would have touched otherwise. */
  rival?: string;
}

/** How sure "tocar 3" was of the 3, and what came second. */
export const aimOf = (
  tokens: readonly TokenChoice[],
  targets: readonly string[],
): Aim | null => {
  let written = '';
  for (const {content, probs} of tokens) {
    written += content;
    const number = /^\s*tocar (\d+)/.exec(written)?.[1];
    if (number) {
      const sure = certainty(number, targets, probs);
      const rival = [...probs]
        .sort((a, b) => b.prob - a.prob)
        .map(({tok_str}) => tok_str.trim())
        .find(token => token !== number && targets.includes(token));
      return sure === null ? null : {sure, ...(rival ? {rival} : {})};
    }
  }
  return null;
};
