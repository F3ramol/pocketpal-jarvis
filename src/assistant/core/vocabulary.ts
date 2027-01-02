import {lang} from './lang';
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

/** Installed apps named to the recognizer. */
const APPS_CHARS = 140;
const CUSTOM_CHARS = 200;

export const parseCustomVocabulary = (text: string): string[] =>
  text
    .split(/[,;\n]/)
    .map(word => word.trim())
    .filter(Boolean);

const distinct = (words: readonly string[]): string[] => {
  const seen = new Set<string>();
  return words.filter(word => {
    const key = normalize(word);
    if (!key || key.length > 30 || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

/** Words that may be corrected: the person's first, then the defaults. */
export const buildVocabulary = (custom: readonly string[]): string[] =>
  distinct([...custom, ...DEFAULT_VOCABULARY]);

const listUpTo = (words: readonly string[], limit: number): string => {
  let list = '';
  for (const word of words) {
    const next = list ? `${list}, ${word}` : word;
    if (next.length > limit) {
      break;
    }
    list = next;
  }
  return list;
};

const EXAMPLE =
  'Eu uso WhatsApp, YouTube e Spotify. Jarvis, pesquisa isso no Firefox e depois toca uma música.';
const EXAMPLE_EN =
  'I use WhatsApp, YouTube and Spotify. Jarvis, search this in Firefox and then play a song.';
const example = () => (lang() === 'en' ? EXAMPLE_EN : EXAMPLE);

/**
 * Whisper goes on in the style of the prompt. Whole sentences make it write
 * whole sentences; a long list of names makes it hear names everywhere.
 */
export const buildWhisperPrompt = (
  custom: readonly string[],
  appLabels: readonly string[] = [],
): string => {
  const sample = example();
  const known = new Set(normalize(sample).split(' '));
  const own = listUpTo(distinct(custom), CUSTOM_CHARS);
  const apps = listUpTo(
    distinct(appLabels).filter(label => !known.has(normalize(label))),
    APPS_CHARS,
  );
  return [
    own && `${own}.`,
    apps && (lang() === 'en' ? `I use ${apps}.` : `Uso ${apps}.`),
    sample,
  ]
    .filter(Boolean)
    .join(' ');
};

/** Far more than anyone says in a second. */
const MAX_CHARS_PER_S = 32;

/** Nothing, the same words over and over, or too many for so little sound. */
export const looksBroken = (text: string, ms: number): boolean => {
  const words = normalize(text).split(' ').filter(Boolean);
  if (words.length === 0 || text.length > 20 + (ms / 1000) * MAX_CHARS_PER_S) {
    return true;
  }
  const groups = new Map<string, number>();
  for (let i = 0; i + 3 <= words.length; i++) {
    const group = words.slice(i, i + 3).join(' ');
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  return Math.max(0, ...groups.values()) >= 3;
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

/** On noise it may also repeat what it was given. */
const EXAMPLE_PARTS = [EXAMPLE, EXAMPLE_EN].flatMap(sample =>
  sample.split('.').map(normalize).filter(Boolean),
);

export const isHallucination = (text: string): boolean => {
  const plain = normalize(text);
  return (
    !plain ||
    HALLUCINATIONS.some(phrase => plain.startsWith(phrase)) ||
    plain === normalize(EXAMPLE) ||
    plain === normalize(EXAMPLE_EN) ||
    EXAMPLE_PARTS.includes(plain)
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
