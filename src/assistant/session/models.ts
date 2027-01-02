import {AppState} from 'react-native';

import {toJS, when} from 'mobx';
import {isHydrated} from 'mobx-persist-store';

import {whisperAsrEngine} from '../../services/asr';
import type {AsrTier} from '../../services/asr';
import {ttsRuntime} from '../../services/tts';
import {asrStore, chatSessionStore, modelStore, ttsStore} from '../../store';
import {
  toApiCompletionParams,
  type ApiCompletionParams,
} from '../../utils/completionTypes';
import type {Model} from '../../utils/types';
import {ModelOrigin} from '../../utils/types';
import {tr} from '../core/lang';
import type {Notes} from '../core/notebook';
import {AssistantBridge} from '../native/AssistantBridge';
import {applyDownloadedRecipes, recipeBook} from '../recipes/recipes';
import {jarvisRuntime} from '../runtime';
import {phoneWiki} from '../search/phoneWiki';
import {jarvisSettings} from '../settings/jarvisSettings';

import {applyLanguageDefaults} from './defaults';
import {warmLoop, type Exchange} from './loop';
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
    await applyLanguageDefaults();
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
        ? tr(
            'No modo offline preciso de um modelo baixado no celular.',
            'In offline mode I need a model downloaded on the phone.',
          )
        : tr(
            'Baixe um modelo primeiro, na tela Modelos.',
            'Download a model first, on the Models screen.',
          ),
    );
  }
  await modelStore.selectModel(wanted);
  if (!modelStore.engine) {
    throw new JarvisError(
      tr('Não consegui carregar o modelo.', 'I could not load the model.'),
    );
  }
};

/**
 * The chat's own settings (temperature and the rest), so that the model thinks
 * by voice as well as it does in the chat. Thinking first is a Jarvis choice.
 */
export const chatSettings = async (): Promise<Partial<ApiCompletionParams>> => {
  let settings: Partial<ApiCompletionParams> = {};
  try {
    settings = toApiCompletionParams(
      await chatSessionStore.getCurrentCompletionSettings(),
    );
  } catch (error) {
    console.warn('[jarvis] chat settings not read:', error);
  }
  return {...settings, enable_thinking: jarvisSettings.thinks};
};

/**
 * Runs before every order: a chat in the app may have replaced what the
 * engine remembers. When it did not, this costs only a few tokens.
 */
const warm = async (history: Exchange[], notes?: Notes): Promise<void> => {
  if (!modelStore.context) {
    return;
  }
  const settings = await chatSettings();
  const lease = modelStore.tryAcquireGeneration();
  if (!lease) {
    return;
  }
  try {
    await warmLoop(lease.engine, {
      settings,
      stop: toJS(modelStore.activeModel?.stopWords),
      history,
      web: !jarvisSettings.offline,
      notes,
      recipes: recipeBook().receitas.length > 0,
      locked: await AssistantBridge.isLocked(),
      wiki: (await phoneWiki()) !== undefined,
    });
  } catch (error) {
    console.warn('[jarvis] prompt warm-up failed:', error);
  } finally {
    lease.end();
  }
};

let modelLoading: Promise<void> | null = null;

/** Loads the chat model once however many callers ask. */
export const ensureModel = (
  history: Exchange[] = [],
  notes?: Notes,
): Promise<void> => {
  modelLoading ??= prepareStores()
    .then(loadModel)
    .then(() => warm(history, notes))
    .finally(() => {
      modelLoading = null;
    });
  return modelLoading;
};

export const ensureRecognizer = async (): Promise<AsrTier> => {
  await prepareStores();
  if (!asrStore.isSelectedTierReady) {
    throw new JarvisError(
      tr(
        'Baixe o reconhecimento de voz (Whisper) nas Configurações.',
        'Download speech recognition (Whisper) in Settings.',
      ),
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
