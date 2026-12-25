import {AppState} from 'react-native';

import {jarvisSettings} from './jarvisSettings';

/**
 * PocketPal warns about memory on every load. Once accepted the warning stays
 * accepted, and with the app off screen there is nobody to show it to: an
 * Alert there would never be answered and the load would hang.
 */
export const skipMemoryWarning = async (): Promise<boolean> => {
  await jarvisSettings.ready;
  return (
    jarvisSettings.memoryWarningAccepted ||
    AppState.currentState === 'background'
  );
};

export const memoryWarningAccepted = (): boolean =>
  jarvisSettings.memoryWarningAccepted;

export const acceptMemoryWarning = (): void =>
  jarvisSettings.acceptMemoryWarning();
