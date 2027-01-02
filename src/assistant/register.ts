import {AppRegistry, Platform} from 'react-native';

import {reaction} from 'mobx';

import {AssistantBridge} from './native/AssistantBridge';
import {jarvisSession} from './session/JarvisSession';
import {applyKeepLoaded, prepareStores, warmUp} from './session/models';
import {jarvisSettings} from './settings/jarvisSettings';
import {syncLanguage} from './settings/language';

/** Must match AssistantJsTasks.kt. */
const SESSION_TASK = 'JarvisSession';
const WARM_UP_TASK = 'JarvisWarmUp';

/**
 * Called from index.js, so it also runs when Android starts the JavaScript
 * with no screen. While one of these tasks runs, React Native keeps its timers
 * going with the app in background; without a task they stop.
 */
export const registerJarvis = (): void => {
  if (Platform.OS !== 'android' || !AssistantBridge.isAvailable) {
    return;
  }
  let bubbleRunning = false;
  const sync = () => applyKeepLoaded(bubbleRunning);
  // The island and the notification speak the language picked in the app.
  jarvisSettings.ready
    .then(syncLanguage)
    .catch(error => console.warn('[jarvis] language not synced:', error));

  // A session that starts from a cold process must keep its models even
  // before the settings are read, so the bubble state is asked for first.
  const synced = AssistantBridge.getStatus()
    .then(status => {
      bubbleRunning = status.bubbleRunning;
      return jarvisSettings.ready;
    })
    .then(sync)
    .catch(error => console.warn('[jarvis] status not read:', error));

  AssistantBridge.onBubbleChanged(running => {
    bubbleRunning = running;
    sync();
  });
  reaction(() => jarvisSettings.keepLoaded, sync);

  AppRegistry.registerHeadlessTask(SESSION_TASK, () => async () => {
    await synced;
    await jarvisSession.start();
  });
  AppRegistry.registerHeadlessTask(WARM_UP_TASK, () => async () => {
    await synced;
    if (jarvisSettings.keepLoaded) {
      await warmUp();
    } else {
      await prepareStores();
    }
  });
};
