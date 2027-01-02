/** Text matching for spoken Portuguese that contains foreign app names. */

export const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Folds a word to roughly how a Brazilian says it, so that "uatizap" and
 * "WhatsApp", or "iutube" and "YouTube", land close to each other.
 */
export const phonetic = (text: string): string =>
  normalize(text)
    .replace(/\s+/g, '')
    .replace(/wh/g, 'u')
    .replace(/you/g, 'iu')
    .replace(/oo/g, 'u')
    .replace(/ee|ea|ai/g, 'i')
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/ck|qu|q|c(?![eihy])/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/sh|ch/g, 'x')
    .replace(/w/g, 'u')
    .replace(/y/g, 'i')
    .replace(/z/g, 's')
    .replace(/ts(?=[aeiou])/g, 'tis')
    .replace(/h/g, '')
    .replace(/(.)\1+/g, '$1')
    .replace(/[ei]$/, '');

export const editDistance = (a: string, b: string): number => {
  let previous = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        row[j - 1]! + 1,
        previous[j]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = row;
  }
  return previous[b.length]!;
};

/** 0..1, 1 being the same string. */
export const similarity = (a: string, b: string): number => {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 0 : 1 - editDistance(a, b) / longest;
};

export interface AppEntry {
  packageName: string;
  label: string;
}

/** How people call apps whose label is different on the launcher. */
const NICKNAMES: Record<string, string[]> = {
  zap: ['whatsapp'],
  zapzap: ['whatsapp'],
  whats: ['whatsapp'],
  insta: ['instagram'],
  face: ['facebook'],
  navegador: ['chrome', 'firefox', 'brave', 'samsung internet', 'edge'],
  internet: ['chrome', 'firefox', 'brave', 'samsung internet', 'edge'],
  configuracoes: ['configuracoes', 'configurar', 'settings', 'ajustes'],
  ajustes: ['configuracoes', 'configurar', 'settings', 'ajustes'],
  camera: ['camera', 'camara'],
  galeria: ['galeria', 'gallery', 'fotos', 'google fotos', 'photos'],
  fotos: ['google fotos', 'fotos', 'photos', 'galeria'],
  mapas: ['maps', 'google maps', 'mapas'],
  email: ['gmail', 'outlook', 'email'],
  'e mail': ['gmail', 'outlook', 'email'],
  telefone: ['telefone', 'phone', 'dialer'],
  mensagens: ['mensagens', 'messages'],
  relogio: ['relogio', 'clock'],
  calculadora: ['calculadora', 'calculator'],
  agenda: ['google agenda', 'agenda', 'calendario', 'calendar'],
  loja: ['play store', 'google play store'],
};

const scoreApp = (wanted: string, app: AppEntry): number => {
  const label = normalize(app.label);
  if (app.packageName.toLowerCase() === wanted || label === wanted) {
    return 1;
  }
  const plainWanted = normalize(wanted);
  if (label === plainWanted) {
    return 1;
  }
  const words = label.split(' ');
  if (plainWanted.length >= 3 && words.includes(plainWanted)) {
    return 0.92;
  }
  if (plainWanted.length >= 3 && label.startsWith(plainWanted)) {
    return 0.9;
  }
  const spokenWanted = phonetic(wanted);
  const spokenLabel = phonetic(app.label);
  if (spokenWanted && spokenWanted === spokenLabel) {
    return 0.95;
  }
  return Math.max(
    similarity(plainWanted, label),
    similarity(spokenWanted, spokenLabel),
    ...words
      .filter(word => word.length >= 4)
      .map(word => 0.9 * similarity(spokenWanted, phonetic(word))),
  );
};

export const APP_MATCH_THRESHOLD = 0.68;

export const rankApps = (
  wanted: string,
  apps: AppEntry[],
): Array<{app: AppEntry; score: number}> => {
  const names = [wanted, ...(NICKNAMES[normalize(wanted)] ?? [])];
  return apps
    .map(app => ({
      app,
      score: Math.max(
        // A nickname's first target wins over its later ones.
        ...names.map((name, i) => scoreApp(name, app) - i * 0.01),
      ),
    }))
    .sort((a, b) => b.score - a.score);
};

export const findApp = (wanted: string, apps: AppEntry[]): AppEntry | null => {
  const best = rankApps(wanted, apps)[0];
  return best && best.score >= APP_MATCH_THRESHOLD ? best.app : null;
};
