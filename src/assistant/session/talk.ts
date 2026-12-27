import type {CompletionEngine} from '../../utils/completionTypes';
import {spokenDate} from '../core/commands';
import {examplesLike} from '../core/examples';
import {pausedJob, renderPaused} from '../core/job';
import {renderKept, type Notes} from '../core/notebook';
import {renderProfile} from '../core/profile';
import {parseText} from '../core/telegram';

import {decideManual, requests} from './manuals';
import {baseParams, clip, message, type Message} from './turn';

export interface Exchange {
  user: string;
  answer: string;
  /** What was done for it, as the model would have written it. */
  action?: string;
}

/**
 * The exchanges before this one. After an action the model must see the
 * action, not the sentence spoken: otherwise it learns to say it did things
 * without doing them. The sentence goes to the start of the next message.
 */
export const past = (
  history: Exchange[],
): {messages: Message[]; carry: string} => {
  let carry = '';
  const messages = history
    // Saved by an older version: what it should neither copy nor offer again.
    .filter(
      ({action}) => !/^(?:\{|ligar\b|mensagem_whatsapp\b)/.test(action ?? ''),
    )
    .flatMap(({user, answer, action}) => {
      const asked = message('user', carry + clip(user, 300));
      carry = action ? `(Resultado: ${clip(answer, 200)})\n` : '';
      return [
        asked,
        message('assistant', action ?? clip(parseText(answer), 300)),
      ];
    });
  return {messages, carry};
};

/** The order with what is known around it, up to the question of its kind. */
export const conversation = (
  task: string,
  history: Exchange[],
  notes: Notes | undefined,
  two: boolean,
): Message[] => {
  const now = new Date();
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const {messages, carry} = past(history);
  return [
    message('system', decideManual(two)),
    ...messages,
    message(
      'user',
      [
        notes && renderProfile(notes.profile, task),
        notes && renderKept(notes),
        renderPaused(pausedJob(notes?.job)),
        `${carry}(${spokenDate(now)}, ${clock}) ${task}`,
        `Pedidos parecidos:\n${examplesLike(task)}`,
        `Pedido: ${task}`,
        requests.kind,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
  ];
};

/** The same conversation, with the kind already chosen and the next request. */
export const then = (
  before: readonly Message[],
  word: string,
  request: string,
): Message[] => [
  ...before,
  message('assistant', word),
  message('user', request),
];

/** Evaluates what is already known ahead of time, while the person speaks. */
export const warmPrompt = async (
  engine: CompletionEngine,
  stop?: string[],
  history: Exchange[] = [],
  two = false,
): Promise<void> => {
  await engine.completion({
    ...baseParams(stop),
    messages: [
      message('system', decideManual(two)),
      ...past(history).messages,
      message('user', 'oi'),
    ],
    n_predict: 0,
  } as Parameters<CompletionEngine['completion']>[0]);
};
