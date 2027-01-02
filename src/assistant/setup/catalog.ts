/**
 * The Wikipedias Kiwix offers, one per language, without pictures: all the
 * text of every article. Read from Kiwix's own list when there is internet;
 * a few known ones otherwise.
 */

export const KIWIX_LIST = 'https://download.kiwix.org/zim/wikipedia/';

export interface WikiEdition {
  /** Kiwix's language code: pt, en, es... */
  lang: string;
  file: string;
  url: string;
  /** About the size, in bytes. */
  bytes: number;
  /** As Kiwix writes it: 6.6G. */
  size: string;
  /** Year and month of the copy. */
  date: string;
}

/** Each language by its own name, so nobody needs a translation. */
const NAMES: Record<string, string> = {
  pt: 'Português',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  it: 'Italiano',
  nl: 'Nederlands',
  pl: 'Polski',
  ru: 'Русский',
  uk: 'Українська',
  ja: '日本語',
  zh: '中文',
  ko: '한국어',
  ar: 'العربية',
  fa: 'فارسی',
  he: 'עברית',
  hi: 'हिन्दी',
  bn: 'বাংলা',
  tr: 'Türkçe',
  id: 'Bahasa Indonesia',
  ms: 'Bahasa Melayu',
  vi: 'Tiếng Việt',
  th: 'ไทย',
  sv: 'Svenska',
  da: 'Dansk',
  no: 'Norsk',
  fi: 'Suomi',
  cs: 'Čeština',
  ro: 'Română',
  el: 'Ελληνικά',
  hu: 'Magyar',
  ca: 'Català',
  gl: 'Galego',
  eu: 'Euskara',
  eo: 'Esperanto',
  la: 'Latina',
};

export const languageName = (code: string): string =>
  NAMES[code] ?? code.toUpperCase();

/** The list's sizes are in binary units: 6.6G is 6.6 × 1024³ bytes. */
const UNIT: Record<string, number> = {
  K: 1024,
  M: 1024 ** 2,
  G: 1024 ** 3,
  T: 1024 ** 4,
};

const edition = (lang: string, file: string, size: string): WikiEdition => {
  const match = /^([\d.]+)([KMGT])$/.exec(size);
  return {
    lang,
    file,
    url: KIWIX_LIST + file,
    bytes: match ? Math.round(Number(match[1]) * UNIT[match[2]]) : 0,
    size,
    date: /_(\d{4}-\d{2})\.zim$/.exec(file)?.[1] ?? '',
  };
};

/** Read from Kiwix in January 2027; the live list replaces them. */
export const KNOWN: WikiEdition[] = [
  edition('pt', 'wikipedia_pt_all_nopic_2026-05.zim', '6.6G'),
  edition('en', 'wikipedia_en_all_nopic_2026-06.zim', '49G'),
  edition('es', 'wikipedia_es_all_nopic_2026-10.zim', '12G'),
  edition('fr', 'wikipedia_fr_all_nopic_2026-05.zim', '12G'),
  edition('de', 'wikipedia_de_all_nopic_2026-12.zim', '19G'),
  edition('it', 'wikipedia_it_all_nopic_2026-11.zim', '10G'),
];

/** The newest copy of each language, from the HTML of Kiwix's list. */
export const parseList = (html: string): WikiEdition[] => {
  const newest = new Map<string, WikiEdition>();
  const row =
    /href="(wikipedia_([a-z-]+)_all_nopic_(\d{4}-\d{2})\.zim)">[^<]*<\/a>\s+\S+\s+\S+\s+([\d.]+[KMGT])/g;
  for (const match of html.matchAll(row)) {
    const [, file, lang, date, size] = match;
    const known = newest.get(lang);
    if (!known || date > known.date) {
      newest.set(lang, edition(lang, file, size));
    }
  }
  return [...newest.values()];
};

/**
 * The person's language first, then the languages with a name here, then the
 * rest by size.
 */
export const sortEditions = (
  editions: WikiEdition[],
  first: string,
): WikiEdition[] =>
  [...editions].sort((a, b) => {
    const rank = (e: WikiEdition) =>
      e.lang === first ? 0 : NAMES[e.lang] ? 1 : 2;
    return rank(a) - rank(b) || b.bytes - a.bytes;
  });

/** Kiwix's list, or the known ones without internet. */
export const loadEditions = async (
  fetcher?: typeof fetch,
): Promise<{editions: WikiEdition[]; live: boolean}> => {
  try {
    const response = await (fetcher ?? fetch)(KIWIX_LIST);
    if (!response.ok) {
      throw new Error(String(response.status));
    }
    const editions = parseList(await response.text());
    if (editions.length === 0) {
      throw new Error('empty');
    }
    return {editions, live: true};
  } catch {
    return {editions: KNOWN, live: false};
  }
};

/** 6.6G → 6,6 GB, in the person's way of writing numbers. */
export const gigabytes = (bytes: number, locale: string): string =>
  `${(bytes / 1024 ** 3).toLocaleString(locale, {
    maximumFractionDigits: bytes < 10 * 1024 ** 3 ? 1 : 0,
  })} GB`;
