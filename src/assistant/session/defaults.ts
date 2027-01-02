import {asrStore, ttsStore} from '../../store';
import {lang} from '../core/lang';
import {jarvisSettings} from '../settings/jarvisSettings';

import {speaksLanguage, systemVoice} from './voice';

/**
 * Turns the app's own voice settings to the person's language, once per
 * language: what the person changes afterwards stays as they left it.
 */
export const applyLanguageDefaults = async (): Promise<void> => {
  if (jarvisSettings.portugueseApplied) {
    return;
  }
  asrStore.setSpokenLanguage(lang());
  ttsStore.setSupertonicLanguage(lang());
  const voice = ttsStore.currentVoice;
  if (!voice || !speaksLanguage(voice)) {
    const found = await systemVoice().catch(() => null);
    if (!found) {
      return; // tried again on the next start
    }
    ttsStore.setCurrentVoice(found);
  }
  jarvisSettings.markPortugueseApplied();
};
