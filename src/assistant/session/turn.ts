import type {
  ApiCompletionParams,
  CompletionTimings,
} from '../../utils/completionTypes';

export type Message = NonNullable<ApiCompletionParams['messages']>[number];

export const message = (role: string, content: string): Message =>
  ({role, content}) as Message;

export const clip = (text: string, limit: number): string =>
  text.length > limit ? `${text.slice(0, limit)}\n(...)` : text;

/** Where the time of one step went. */
export interface StepCost {
  modelMs: number;
  timings?: CompletionTimings;
  actionMs: number;
}

export const seconds = (since: number): string =>
  `${((Date.now() - since) / 1000).toFixed(1)}s`;
