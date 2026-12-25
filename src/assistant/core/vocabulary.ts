import {normalize, phonetic, similarity} from './text';

/**
 * Foreign words a Brazilian mixes into Portuguese. Whisper reads the initial
 * prompt as earlier text, so words spelled there are the ones it writes.
 */
export const DEFAULT_VOCABULARY = [
  'WhatsApp',
  'YouTube',
  'Instagram',
  'Spotify',
  'Firefox',
  'Chrome',
  'Gmail',
  'GitHub',
  'Telegram',
  'TikTok',
  'Netflix',
  'Google Maps',
  'Wi-Fi',
  'Bluetooth',
  'Android',
  'Jarvis',
];

/** Whisper keeps only the last 224 prompt tokens. */
const PROMPT_CHARS = 420;

export const parseCustomVocabulary = (text: string): string[] =>
  text
    .split(/[,;\n]/)
    .map(word => word.trim())
    .filter(Boolean);

/** User words first, then installed apps, then the defaults, without repeats. */
export const buildVocabulary = (
  custom: string[],
  appLabels: string[],
): string[] => {
  const seen = new Set<string>();
  return [...custom, ...DEFAULT_VOCABULARY, ...appLabels].filter(word => {
    const key = normalize(word);
    if (!key || key.length > 30 || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

export const buildWhisperPrompt = (vocabulary: string[]): string => {
  const intro = 'Comando em português do Brasil, com nomes em inglês: ';
  let words = '';
  for (const word of vocabulary) {
    const next = words ? `${words}, ${word}` : word;
    if (intro.length + next.length + 1 > PROMPT_CHARS) {
      break;
    }
    words = next;
  }
  return `${intro}${words}.`;
};

/** Sentences Whisper invents on noise, learned from subtitled video. */
const HALLUCINATIONS = [
  'legendas pela comunidade amara org',
  'legenda por',
  'legendas por',
  'obrigado por assistir',
  'obrigada por assistir',
  'inscreva se no canal',
  'se inscreva no canal',
  'thanks for watching',
  'thank you for watching',
];

export const isHallucination = (text: string): boolean => {
  const plain = normalize(text);
  return (
    !plain ||
    HALLUCINATIONS.some(phrase => plain.startsWith(phrase)) ||
    plain.startsWith('comando em portugues do brasil')
  );
};

const COMMON_WORDS = new Set(
  (
    'abra abre abrir para pela pelo com sem que quero coloca colocar toca tocar ' +
    'manda mandar mensagem procura pesquisa pesquisar video musica agora depois ' +
    'aqui isso esse essa este esta como qual quando onde porque hoje amanha ' +
    'voce minha minhas meus nome tela botao volta voltar clica clique digite ' +
    'escreve escreva casa conta conte jogo grande pequeno'
  ).split(' '),
);

/**
 * Rewrites a word that merely sounds like a vocabulary entry ("uatizap") with
 * that entry's spelling. Everyday Portuguese words are never touched.
 */
export const correctTranscript = (
  text: string,
  vocabulary: string[],
): string => {
  const entries = vocabulary
    .filter(word => !/\s/.test(word) && normalize(word).length >= 5)
    .map(word => ({word, plain: normalize(word), sound: phonetic(word)}));
  return text.replace(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu, token => {
    const plain = normalize(token);
    if (plain.length < 5 || COMMON_WORDS.has(plain)) {
      return token;
    }
    const sound = phonetic(token);
    let best: {word: string; score: number} | null = null;
    for (const entry of entries) {
      if (entry.plain === plain) {
        return entry.word;
      }
      const score = sound === entry.sound ? 1 : similarity(sound, entry.sound);
      if (!best || score > best.score) {
        best = {word: entry.word, score};
      }
    }
    return best && best.score >= 0.84 ? best.word : token;
  });
};
