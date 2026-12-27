import {AppState} from 'react-native';

import {toJS, when} from 'mobx';
import {isHydrated} from 'mobx-persist-store';

import {whisperAsrEngine} from '../../services/asr';
import type {AsrTier} from '../../services/asr';
import {ttsRuntime} from '../../services/tts';
import {asrStore, modelStore, ttsStore} from '../../store';
import type {Model} from '../../utils/types';
import {ModelOrigin} from '../../utils/types';
import {applyDownloadedRecipes} from '../recipes/recipes';
import {jarvisRuntime} from '../runtime';
import {jarvisSettings} from '../settings/jarvisSettings';

import {applyPortugueseDefaults} from './defaults';
import {closeStrong, hasStrong, warmStrong} from './strong';
import {warmPrompt, type Exchange} from './talk';
import {loadVoice} from './voice';

/** Shown to the person as is. */
export class JarvisError extends Error {}

let storesReady: Promise<void> | null = null;

/** What App.tsx does on mount; without a screen nobody else would do it. */
export const prepareStores = (): Promise<void> => {
  storesReady ??= (async () => {
    await jarvisSettings.ready;
    applyDownloadedRecipes(jarvisSettings.recipesJson);
    await when(() => isHydrated(modelStore) && isHydrated(ttsStore), {
      timeout: 10_000,
    }).catch(() => {});
    await Promise.all([ttsStore.init(), asrStore.init()]);
    await applyPortugueseDefaults();
  })();
  return storesReady;
};

const chooseModel = (): Model | undefined => {
  const local = modelStore.availableModels.filter(
    m => m.origin !== ModelOrigin.REMOTE,
  );
  const available = jarvisSettings.offline ? local : modelStore.availableModels;
  return (
    available.find(m => m.id === jarvisSettings.modelId) ??
    available.find(m => m.id === modelStore.activeModelId) ??
    available.find(m => m.id === modelStore.lastUsedModel?.id) ??
    local[0]
  );
};

const loadModel = async (): Promise<void> => {
  if (modelStore.isContextLoading) {
    await when(() => !modelStore.isContextLoading, {timeout: 120_000});
  }
  const wanted = chooseModel();
  if (
    modelStore.engine &&
    !(jarvisSettings.offline && !wanted) &&
    (!wanted || modelStore.activeModelId === wanted.id)
  ) {
    return;
  }
  if (!wanted) {
    throw new JarvisError(
      jarvisSettings.offline
        ? 'No modo offline preciso de um modelo baixado no celular.'
        : 'Baixe um modelo no PocketPal primeiro.',
    );
  }
  await modelStore.selectModel(wanted);
  if (!modelStore.engine) {
    throw new JarvisError('Não consegui carregar o modelo.');
  }
};

/**
 * Runs before every order: a chat in the app may have replaced what the
 * engine remembers. When it did not, this costs only a few tokens.
 */
const warm = async (history: Exchange[]): Promise<void> => {
  if (!modelStore.context) {
    return;
  }
  if (hasStrong()) {
    // Not waited for: who needs it waits for it.
    warmStrong(({engine, stop}) => warmPrompt(engine, stop, history, true));
  }
  const lease = modelStore.tryAcquireGeneration();
  if (!lease) {
    return;
  }
  try {
    await warmPrompt(
      lease.engine,
      toJS(modelStore.activeModel?.stopWords),
      history,
      hasStrong(),
    );
  } catch (error) {
    console.warn('[jarvis] prompt warm-up failed:', error);
  } finally {
    lease.end();
  }
};

let modelLoading: Promise<void> | null = null;

/** Loads the chat model once however many callers ask. */
export const ensureModel = (history: Exchange[] = []): Promise<void> => {
  modelLoading ??= prepareStores()
    .then(loadModel)
    .then(() => warm(history))
    .finally(() => {
      modelLoading = null;
    });
  return modelLoading;
};

export const ensureRecognizer = async (): Promise<AsrTier> => {
  await prepareStores();
  if (!asrStore.isSelectedTierReady) {
    throw new JarvisError(
      'Baixe o reconhecimento de voz (Whisper) nas configurações do PocketPal.',
    );
  }
  await whisperAsrEngine.preload(asrStore.selectedTier);
  return asrStore.selectedTier;
};

/** Everything a session needs; used to be ready before the first tap. */
export const warmUp = async (): Promise<void> => {
  await Promise.allSettled([
    ensureRecognizer(),
    loadVoiceReady(),
    ensureModel(),
  ]);
};

export const loadVoiceReady = async () => {
  await prepareStores();
  return loadVoice();
};

/** Applies `keepLoaded` to PocketPal's own background release. */
export const applyKeepLoaded = (bubbleRunning: boolean): void => {
  const keep = bubbleRunning && jarvisSettings.keepLoaded;
  jarvisRuntime.keepLoaded = keep;
  if (keep) {
    modelStore.disableAutoRelease('jarvis');
  } else {
    modelStore.enableAutoRelease('jarvis');
    if (!jarvisRuntime.sessionActive) {
      closeStrong().catch(() => {});
    }
  }
};

/** Frees the models after a session when the person chose to save memory. */
export const releaseIfUnwanted = async (): Promise<void> => {
  if (jarvisRuntime.keepLoaded || AppState.currentState === 'active') {
    return;
  }
  await Promise.allSettled([
    whisperAsrEngine.release(),
    ttsRuntime.release(),
    modelStore.activeModel?.origin === ModelOrigin.REMOTE
      ? Promise.resolve()
      : modelStore.releaseContext(),
  ]);
};
