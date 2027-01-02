import {initLocale} from '../../locales';
import {uiStore} from '../../store';
import type {Lang} from '../core/lang';
import {AssistantBridge} from '../native/AssistantBridge';
import {applyLanguageDefaults} from '../session/defaults';

import {jarvisSettings} from './jarvisSettings';

/** The app's own screens follow: Brazilian Portuguese or English. */
const APP_LANGUAGE = {pt: 'pt_BR', en: 'en'} as const;

/**
 * One switch for everything: the assistant's screens, what it says and hears,
 * its voice, the island, and the rest of the app.
 */
export const switchLanguage = async (value: Lang): Promise<void> => {
  jarvisSettings.setLanguage(value);
  uiStore.setLanguage(APP_LANGUAGE[value]);
  initLocale(APP_LANGUAGE[value]);
  AssistantBridge.setLanguage(value);
  await applyLanguageDefaults().catch(error =>
    console.warn('[jarvis] language defaults not applied:', error),
  );
};

/** At start: the native side and the app agree with what was chosen. */
export const syncLanguage = (): void => {
  AssistantBridge.setLanguage(jarvisSettings.language);
};
