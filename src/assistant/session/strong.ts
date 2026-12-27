import {initLlama, type LlamaContext} from 'llama.rn';

import {LocalCompletionEngine} from '../../api/completionEngines';
import NativeHardwareInfo from '../../specs/NativeHardwareInfo';
import {modelStore} from '../../store';
import type {CompletionEngine} from '../../utils/completionTypes';
import {getModelMemoryRequirement} from '../../utils/memoryEstimator';
import {ModelOrigin, type Model} from '../../utils/types';
import {jarvisSettings} from '../settings/jarvisSettings';

/**
 * The strong model: it understands the order and chooses each step, beside the
 * fast one, which speaks. Anything that goes wrong here leaves the fast model
 * in charge, never the person without an answer.
 */

export interface Brain {
  engine: CompletionEngine;
  stop?: string[];
}

interface Loaded {
  context: LlamaContext;
  brain: Brain;
}

/** It reads one question at a time, never a long conversation. */
const MAX_CONTEXT = 4096;

let loading: {id: string; done: Promise<Loaded | null>} | null = null;
/** Tried once per session: a second try would only cost the wait again. */
let failedId: string | null = null;
/** It may be reading ahead what comes in every order. */
let warming: Promise<void> = Promise.resolve();

const chosen = (): Model | undefined =>
  modelStore.availableModels.find(
    model =>
      model.id === jarvisSettings.strongModelId &&
      model.origin !== ModelOrigin.REMOTE,
  );

/** Whether there is a second model at all, different from the one in use. */
export const hasStrong = (): boolean => {
  const model = chosen();
  return (
    model !== undefined &&
    model.id !== modelStore.activeModelId &&
    model.id !== failedId
  );
};

const load = async (model: Model): Promise<Loaded | null> => {
  const path = await modelStore.getModelFullPath(model);
  const free = await NativeHardwareInfo.getAvailableMemory().catch(() => 0);
  const n_ctx = Math.min(modelStore.contextInitParams.n_ctx, MAX_CONTEXT);
  const params = {
    ...(await modelStore.getEffectiveContextInitParams(path)),
    n_ctx,
  };
  const needed = getModelMemoryRequirement(model, undefined, {
    ...modelStore.contextInitParams,
    n_ctx,
    state_cache_budget_mb: params.state_cache_budget_mb ?? 0,
  });
  if (free > 0 && free < needed) {
    // Loading it anyway could make Android close the app.
    jarvisSettings.setStrongProblem(
      `Não coube junto com o rápido: precisa de ${(needed / 1e9).toFixed(1)} GB e havia ${(free / 1e9).toFixed(1)} GB livres. Escolha um menor.`,
    );
    return null;
  }
  const context = await initLlama({
    model: path,
    ...params,
    n_batch: Math.min(params.n_batch ?? n_ctx, n_ctx),
  });
  jarvisSettings.setStrongProblem('');
  return {
    context,
    brain: {
      engine: new LocalCompletionEngine(context),
      stop: model.stopWords?.slice(),
    },
  };
};

const open = async (): Promise<Brain | null> => {
  if (!hasStrong()) {
    return null;
  }
  const model = chosen()!;
  if (loading && loading.id !== model.id) {
    await closeStrong();
  }
  // Set before anything is awaited: two callers must not load it twice.
  loading ??= {
    id: model.id,
    done: load(model).catch(error => {
      console.warn('[jarvis] strong model not loaded:', error);
      jarvisSettings.setStrongProblem(
        'Não consegui carregar. O rápido fez tudo sozinho.',
      );
      return null;
    }),
  };
  const loaded = await loading.done;
  if (!loaded) {
    failedId = model.id;
    loading = null;
  }
  return loaded?.brain ?? null;
};

/** Ready to answer; one model cannot do two things at once. */
export const openStrong = async (): Promise<Brain | null> => {
  const brain = await open();
  await warming;
  return brain;
};

/** Loads it and has it read ahead, while the person still speaks. */
export const warmStrong = (
  read: (brain: Brain) => Promise<void>,
): Promise<void> => {
  warming = warming
    .then(async () => {
      const brain = await open();
      if (brain) {
        await read(brain);
      }
    })
    .catch(error => {
      console.warn('[jarvis] strong model not warmed:', error);
    });
  return warming;
};

/** A new conversation may try again what did not fit in the last one. */
export const forgetStrongFailure = (): void => {
  failedId = null;
};

export const closeStrong = async (): Promise<void> => {
  await warming;
  const current = loading;
  loading = null;
  failedId = null;
  await (await current?.done)?.context.release().catch(error => {
    console.warn('[jarvis] strong model not released:', error);
  });
};
