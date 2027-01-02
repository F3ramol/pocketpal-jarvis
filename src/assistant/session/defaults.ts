import {asrStore, ttsStore} from '../../store';
import {jarvisSettings} from '../settings/jarvisSettings';

import {systemPortugueseVoice} from './voice';

/**
 * Turns PocketPal's own voice settings to Portuguese, once: what the person
 * changes afterwards stays as they left it.
 */
export const applyPortugueseDefaults = async (): Promise<void> => {
  if (jarvisSettings.portugueseApplied) {
    return;
  }
  asrStore.setSpokenLanguage('pt');
  if (ttsStore.supertonicLanguage === 'na') {
    ttsStore.setSupertonicLanguage('pt');
  }
  const voice = ttsStore.currentVoice;
  const portuguese =
    voice?.engine === 'supertonic' || /^(pt|por)/i.test(voice?.language ?? '');
  if (!portuguese) {
    const brazilian = await systemPortugueseVoice().catch(() => null);
    if (!brazilian) {
      return; // tried again on the next start
    }
    ttsStore.setCurrentVoice(brazilian);
  }
  jarvisSettings.markPortugueseApplied();
};
