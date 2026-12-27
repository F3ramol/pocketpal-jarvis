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

export interface Pick {
  /** Of the chance given to anything allowed, the part of the one written. */
  sure: number;
  /** What it would have written otherwise. */
  rival?: string;
}

/**
 * How sure a choice was. A small model cannot tell when it is wrong if asked,
 * but the numbers behind it often do. A word may take several tokens ("1" and
 * "2" for 12), so each one counts among the words still possible there. Null
 * when there is nothing to measure.
 */
export const pickOf = (
  tokens: readonly TokenChoice[],
  chosen: string,
  words: readonly string[],
): Pick | null => {
  const plain = words.map(word => ({word, text: word.toLowerCase()}));
  const target = chosen.toLowerCase();
  let written = '';
  let sure = 1;
  let measured = false;
  let rival: {word: string; prob: number} | undefined;
  for (const {content, probs} of tokens) {
    if (!target.startsWith(written) || written === target) {
      break;
    }
    let all = 0;
    let own = 0;
    for (const {tok_str: token, prob} of probs) {
      const start = (
        written ? written + token : token.trimStart()
      ).toLowerCase();
      if (start === written) {
        continue;
      }
      const fits = plain.filter(({text}) => text.startsWith(start));
      if (fits.length === 0) {
        continue;
      }
      all += prob;
      if (target.startsWith(start)) {
        own += prob;
      } else if (!rival || prob > rival.prob) {
        const other = fits.find(({text}) => text === start) ?? fits[0]!;
        rival = {word: other.word, prob};
      }
    }
    if (all > 0) {
      measured = true;
      sure *= own / all;
    }
    written = (written + content).trimStart().toLowerCase();
  }
  return measured ? {sure, ...(rival ? {rival: rival.word} : {})} : null;
};
