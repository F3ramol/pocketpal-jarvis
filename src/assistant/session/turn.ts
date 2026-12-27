import type {
  ApiCompletionParams,
  CompletionEngine,
  CompletionResult,
  CompletionTimings,
} from '../../utils/completionTypes';
import {stopQuietly} from '../../utils/stopQuietly';
import {pickOf} from '../core/choice';
import {lineOf, parseText, wordGrammar} from '../core/telegram';

import type {Brain} from './strong';

export type Message = NonNullable<ApiCompletionParams['messages']>[number];

export const message = (role: string, content: string): Message =>
  ({role, content}) as Message;

export const clip = (text: string, limit: number): string =>
  text.length > limit ? `${text.slice(0, limit)}\n(...)` : text;

export type Who = 'fast' | 'strong';

/** Where the time of one step went. */
export interface StepCost {
  modelMs: number;
  timings?: CompletionTimings;
  actionMs: number;
  who?: Who;
}

export const baseParams = (stop?: string[]): Partial<ApiCompletionParams> => ({
  jinja: true,
  temperature: 0.2,
  top_p: 0.9,
  top_k: 40,
  // Thinking first would leave the person in silence.
  enable_thinking: false,
  reasoning: {enabled: false},
  reasoning_format: 'auto',
  chat_template_kwargs: {enable_thinking: false},
  ...(stop?.length ? {stop} : {}),
});

export interface TurnOptions {
  engine: CompletionEngine;
  signal: AbortSignal;
  stop?: string[];
  /** The strong model, loaded on its first use; null when it cannot be. */
  strong?: () => Promise<Brain | null>;
  onAnswer: (delta: string) => void;
  onThink?: () => void;
  onStep?: (cost: StepCost) => void;
  /** One line per thing thought or done, for the person to see afterwards. */
  onLog?: (line: string) => void;
}

/** An answer runs a few sentences; every other line is short. */
export const ANSWER_TOKENS = 400;
const WORD_TOKENS = 16;
const LIKELY_TOKENS = 20;

export interface AskExtra {
  who?: Who;
  /** Only to choose among things that exist, never to shape an answer. */
  grammar?: string;
  limit?: number;
  temperature?: number;
  /** What is written is the answer, and is spoken as it comes. */
  aloud?: boolean;
  /** Said before it, whatever it writes. */
  opening?: string;
  /** Beside the real work: it must not look like the thinking. */
  quiet?: boolean;
}

export interface Choice<T extends string> {
  word: T;
  /** From 0 to 1; 1 when the engine does not say. */
  sure: number;
  /** What came second. */
  rival?: T;
}

export interface Mind {
  /** There is a strong model besides the fast one. */
  readonly two: boolean;
  ask: (messages: Message[], extra?: AskExtra) => Promise<string>;
  /** One word or number out of a few; null when the engine wrote something else. */
  choose: <T extends string>(
    messages: Message[],
    words: readonly T[],
    who?: Who,
  ) => Promise<Choice<T> | null>;
  /** Resolves when the light model has nothing left to write. */
  idle: () => Promise<void>;
  /** Speaks what is left of an answer. */
  say: (answer: string) => void;
}

export const seconds = (since: number): string =>
  `${((Date.now() - since) / 1000).toFixed(1)}s`;

const percent = (share: number): string => `${Math.round(share * 100)}%`;

const NAMES: Record<Who, string> = {fast: 'rápido', strong: 'poderoso'};

/** Every call to a model goes through here, whichever of the two it is. */
export const createMind = (options: TurnOptions): Mind => {
  const {signal, onAnswer, onLog} = options;
  let spoken = '';

  /** What was already spoken cannot be taken back, only completed. */
  const say = (answer: string) => {
    if (answer.startsWith(spoken)) {
      onAnswer(answer.slice(spoken.length));
      spoken = answer;
    }
  };

  const complete = async (
    brain: Brain,
    messages: Message[],
    params: Partial<ApiCompletionParams>,
    hear: (raw: string) => void,
  ) => {
    let raw = '';
    const {engine} = brain;
    const stopEngine = () => stopQuietly(() => engine.stopCompletion?.());
    signal.addEventListener('abort', stopEngine);
    try {
      const result = await engine.completion(
        {
          ...baseParams(brain.stop),
          ...params,
          messages,
        } as ApiCompletionParams,
        data => {
          if (!signal.aborted && data.content) {
            raw += data.content;
            hear(raw);
          }
        },
      );
      return {result, written: result.content || result.text || raw};
    } finally {
      signal.removeEventListener('abort', stopEngine);
    }
  };

  /** One model answers one thing at a time; the two may work side by side. */
  const queue: Record<Who, Promise<unknown>> = {
    fast: Promise.resolve(),
    strong: Promise.resolve(),
  };
  const inTurn = <T>(who: Who, work: () => Promise<T>): Promise<T> => {
    const result = queue[who].then(work);
    queue[who] = result.catch(() => {});
    return result;
  };

  /** Tries whoever was asked for; the fast one covers for the strong. */
  const run = async (
    wanted: Who,
    messages: Message[],
    params: Partial<ApiCompletionParams>,
    hear: (raw: string) => void = () => {},
    quiet = false,
  ): Promise<{
    written: string;
    result: Partial<CompletionResult>;
    label: string;
  }> => {
    const nothing = {written: '', result: {}, label: 'cancelado'};
    const answerBy = async (who: Who, brain: Brain) => {
      const startedAt = Date.now();
      const {result, written} = await complete(brain, messages, params, hear);
      options.onStep?.({
        modelMs: Date.now() - startedAt,
        timings: result.timings,
        actionMs: 0,
        who,
      });
      return {result, written, label: `${seconds(startedAt)} ${NAMES[who]}`};
    };
    const by = (who: Who, brain: Brain) =>
      inTurn(who, async () =>
        signal.aborted ? nothing : answerBy(who, brain),
      );
    if (signal.aborted) {
      return nothing;
    }
    if (!quiet) {
      options.onThink?.();
    }
    if (wanted === 'strong' && options.strong) {
      const brain = await options.strong();
      if (signal.aborted) {
        return nothing;
      }
      if (brain) {
        try {
          return await by('strong', brain);
        } catch (error) {
          onLog?.(`O poderoso falhou: ${String(error)}`);
          if (spoken) {
            // Half an answer is better than two halves that do not match.
            return {...nothing, written: spoken};
          }
        }
      } else {
        onLog?.('O poderoso não carregou; o rápido fez no lugar dele.');
      }
    }
    return by('fast', {engine: options.engine, stop: options.stop});
  };

  const params = ({grammar, limit, temperature}: AskExtra) => ({
    ...(grammar ? {grammar} : {}),
    n_predict: limit ?? ANSWER_TOKENS,
    ...(temperature === undefined ? {} : {temperature}),
  });

  return {
    two: options.strong !== undefined,
    say,
    idle: async () => {
      await queue.fast;
    },
    ask: async (messages, extra = {}) => {
      const {who = 'fast', aloud, opening = ''} = extra;
      const {written, label} = await run(
        who,
        messages,
        params(extra),
        aloud
          ? raw => {
              const text = parseText(raw);
              if (text) {
                say(opening + text);
              }
            }
          : undefined,
        extra.quiet,
      );
      onLog?.(`${label}: ${written.trim()}`);
      return written;
    },
    choose: async <T extends string>(
      messages: Message[],
      words: readonly T[],
      who: Who = 'fast',
    ) => {
      const {written, result, label} = await run(who, messages, {
        grammar: wordGrammar(words),
        n_predict: WORD_TOKENS,
        temperature: 0,
        n_probs: LIKELY_TOKENS,
        // Before the grammar and the sampler: what it really leaned to.
        post_sampling_probs: false,
      });
      const line = lineOf(written).toLowerCase();
      const word =
        words.find(w => line === w.toLowerCase()) ??
        words.find(w => line.startsWith(`${w.toLowerCase()} `));
      const pick = word
        ? pickOf(result.completion_probabilities ?? [], word, words)
        : null;
      onLog?.(
        `${label}: ${line}${pick ? ` (${percent(pick.sure)} certo)` : ''}`,
      );
      return word
        ? {
            word,
            sure: pick?.sure ?? 1,
            ...(pick?.rival ? {rival: pick.rival as T} : {}),
          }
        : null;
    },
  };
};
