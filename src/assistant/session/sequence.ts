import type {ActionReport, Confirm} from '../core/AndroidActions';
import {tr} from '../core/lang';
import type {AndroidAction} from '../core/protocol';

/** How long a sequence waits for an item of a page still loading. */
const MISSING_TRIES = 5;
const MISSING_WAIT_MS = 700;
/** The page before stays on screen until the next one paints. */
const PAGE_CHANGE_MS = 1500;

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export interface SequenceOptions {
  act: (action: AndroidAction, confirm?: Confirm) => Promise<ActionReport>;
  confirm: Confirm;
  signal: AbortSignal;
  onAction: (action: AndroidAction) => void;
}

/** One turn of the model may carry several steps; the last screen counts. */
export const runSequence = async (
  actions: AndroidAction[],
  {act, confirm, signal, onAction}: SequenceOptions,
): Promise<ActionReport> => {
  const messages: string[] = [];
  let last: ActionReport = {ok: true, message: ''};
  for (const [i, action] of actions.entries()) {
    if (signal.aborted) {
      break;
    }
    if (i > 0 && 'alvo' in action && /^\d+$/.test(action.alvo ?? '')) {
      // The numbers it saw belong to a screen that is gone.
      messages.push(
        tr(
          'Parei aqui: escolha o número nesta tela.',
          'I stopped here: pick the number on this screen.',
        ),
      );
      last = {...last, ok: false};
      break;
    }
    onAction(action);
    const attempt = () =>
      act(action, confirm).catch(
        (error: unknown): ActionReport => ({
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    if (i > 0 && action.acao === 'ler_pagina') {
      await pause(PAGE_CHANGE_MS);
    }
    let report = await attempt();
    // The step before it may have opened a page that is still loading.
    for (
      let tries = 0;
      i > 0 && report.missing && tries < MISSING_TRIES && !signal.aborted;
      tries++
    ) {
      await pause(MISSING_WAIT_MS);
      report = await attempt();
    }
    last = {...report, screen: report.screen ?? last.screen};
    messages.push(report.message);
    if (!report.ok) {
      if (i < actions.length - 1) {
        messages.push(
          tr('Não fiz os passos seguintes.', 'I did not do the next steps.'),
        );
      }
      break;
    }
  }
  return {...last, message: messages.join(' ')};
};
