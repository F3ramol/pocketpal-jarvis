import {jarvisSettings} from '../settings/jarvisSettings';

/** The languages the assistant speaks, listens and shows its screens in. */
export type Lang = 'pt' | 'en';

export const lang = (): Lang => jarvisSettings.language;

/** The text in the person's language; both are written side by side. */
export const tr = (pt: string, en: string): string =>
  jarvisSettings.language === 'en' ? en : pt;

/** The app's name, shown everywhere. */
export const APP_NAME = 'OAIJP';
export const APP_FULL_NAME = 'Offline AI Jarvis Program';
export const REPO_URL = 'https://github.com/F3ramol/pocketpal-jarvis';
