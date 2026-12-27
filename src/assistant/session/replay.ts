import {runAndroidAction} from '../core/AndroidActions';
import type {Habit} from '../core/habits';
import type {AndroidAction} from '../core/protocol';
import {compactScreen, itemLabel} from '../core/screen';
import {bestLines} from '../search/web';

import type {AgentOptions, AgentOutcome} from './agent';
import {runCycle} from './cycle';
import {createTeller} from './phrase';
import {sayFrom} from './research';
import {runSequence} from './sequence';
import type {Mind} from './turn';

const FACT_CHARS = 1500;

/**
 * Does again what worked before, each step checked as it goes. When the phone
 * no longer answers the same way, the habit is forgotten and the order is
 * thought out from where it stopped.
 */
export const replay = async (
  options: AgentOptions,
  mind: Mind,
  {habit, steps}: {habit: Habit; steps: AndroidAction[]},
): Promise<AgentOutcome> => {
  const {signal, task, habits} = options;
  options.onLog?.('Já sei o caminho: repeti o que funcionou da outra vez.');
  options.onTurn?.(1);
  const tellStep = createTeller(mind, task, options.onSay);
  const startedAt = Date.now();
  const report = await runSequence(steps, {
    act: options.act ?? runAndroidAction,
    confirm: options.confirm,
    signal,
    onAction: action => {
      options.onAction(action);
      tellStep(action);
    },
  });
  options.onStep?.({modelMs: 0, actionMs: Date.now() - startedAt});
  if (signal.aborted) {
    return {answer: '', acted: true};
  }
  const end = (answer: string): AgentOutcome => {
    mind.say(answer);
    return {answer, acted: true, action: habit.wantsAnswer ? 'ver' : 'fazer'};
  };
  if (report.refused) {
    return end('Tudo bem, deixei como estava.');
  }
  if (report.ok) {
    const answer = habit.wantsAnswer
      ? await sayFrom(
          mind,
          task,
          report.page
            ? bestLines(task, [report.page], FACT_CHARS)
            : compactScreen(report.screen ?? '', task, FACT_CHARS)
                .split('\n')
                .map(itemLabel)
                .filter(Boolean),
        )
      : 'Pronto.';
    if (signal.aborted) {
      return {answer: '', acted: true};
    }
    if (answer) {
      habits?.learn({...habit, used: habit.used + 1, at: Date.now()});
      return end(answer);
    }
  }
  habits?.forget(habit);
  options.onLog?.(`O caminho mudou, esqueci dele: ${report.message}`);
  return runCycle({...options, progress: report}, {mind});
};
