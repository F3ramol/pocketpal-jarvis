import type {StepCost} from './turn';

const seconds = (ms: number): string =>
  `${(Math.max(0, ms) / 1000).toFixed(1).replace('.', ',')} s`;

const rate = (count: number, ms: number): string =>
  ms > 0 ? `${Math.round((count * 1000) / ms)}/s` : '?';

/** One line saying where the time of the last order went. */
export const describeCost = (
  hearingMs: number,
  steps: StepCost[],
  confirmMs: number,
): string => {
  const sum = (pick: (step: StepCost) => number | undefined) =>
    steps.reduce((total, step) => total + (pick(step) ?? 0), 0);
  const turns = steps.filter(step => step.modelMs > 0).length;
  const strong = steps.filter(step => step.who === 'strong').length;
  const read = sum(s => s.timings?.prompt_n);
  const wrote = sum(s => s.timings?.predicted_n);
  return [
    `Entender a voz: ${seconds(hearingMs)}`,
    `Modelo: ${seconds(sum(s => s.modelMs))} em ${turns} pensada${turns === 1 ? '' : 's'}` +
      (strong > 0 ? `, ${strong} com o poderoso` : '') +
      ` (leu ${read} tokens a ${rate(
        read,
        sum(s => s.timings?.prompt_ms),
      )}, escreveu ${wrote} a ${rate(
        wrote,
        sum(s => s.timings?.predicted_ms),
      )})`,
    `Mexer na tela: ${seconds(sum(s => s.actionMs) - confirmMs)}`,
  ].join('\n');
};
