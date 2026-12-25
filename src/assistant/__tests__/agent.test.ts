import type {CompletionEngine} from '../../utils/completionTypes';
import {runJarvisAgent, type AgentOptions} from '../session/agent';

const setup = (replies: string[], options: Partial<AgentOptions> = {}) => {
  const sent: Array<Array<{role: string; content: string}>> = [];
  const engine = {
    completion: jest.fn(async (params, onToken) => {
      sent.push(params.messages);
      const reply = replies[Math.min(sent.length, replies.length) - 1]!;
      for (const char of reply) {
        onToken?.({content: char});
      }
      return {content: reply, text: reply};
    }),
    stopCompletion: jest.fn(async () => {}),
  };
  const spoken: string[] = [];
  const act = jest.fn(async () => ({
    ok: true,
    message: 'Feito.',
    screen: `App: Teste ${act.mock.calls.length}\n1 [botão] Entrar`,
  }));
  const run = () =>
    runJarvisAgent({
      engine: engine as unknown as CompletionEngine,
      signal: new AbortController().signal,
      task: 'entra lá',
      history: [],
      contextTokens: 4096,
      confirm: async () => false,
      onAnswer: delta => spoken.push(delta),
      onAction: () => {},
      act,
      ...options,
    });
  return {run, act, sent, spoken, engine};
};

const answer = '{"acao":"responder","texto":"Entrei."}';

describe('runJarvisAgent', () => {
  it('acts, sees the new screen and answers', async () => {
    const {run, act, sent, spoken} = setup([
      '{"acao":"abrir_app","app":"Teste"}',
      '{"acao":"tocar","alvo":"1"}',
      answer,
    ]);
    await expect(run()).resolves.toEqual({answer: 'Entrei.', acted: true});
    expect(act).toHaveBeenCalledTimes(2);
    expect(spoken.join('')).toBe('Entrei.');
    const last = sent[2]!.map(m => m.content).join('\n');
    // Only the newest screen is kept: the older one is no longer true.
    expect(last).toContain('App: Teste 2');
    expect(last).not.toContain('App: Teste 1');
  });

  it('stays inside a small context', async () => {
    const {run, sent} = setup(
      [
        ...Array.from(
          {length: 8},
          (_, i) => `{"acao":"tocar","alvo":"item ${i}"}`,
        ),
        answer,
      ],
      {
        contextTokens: 2048,
        act: async () => ({
          ok: true,
          message: 'x'.repeat(300),
          screen: 'y'.repeat(9000),
        }),
      },
    );
    await run();
    for (const messages of sent.slice(1)) {
      const size = messages.reduce((sum, m) => sum + m.content.length, 0);
      expect(size).toBeLessThanOrEqual((2048 - 400) * 3);
    }
  });

  it('stops when it only repeats itself', async () => {
    const act = jest.fn(async () => ({ok: false, message: 'Não achei.'}));
    const {run} = setup(['{"acao":"tocar","alvo":"9"}'], {act});
    const outcome = await run();
    expect(act).toHaveBeenCalledTimes(3);
    expect(outcome.answer).toContain('Não consegui terminar');
  });

  it('accepts an engine that ignores the format', async () => {
    const {run, spoken} = setup(['Bom dia!']);
    await expect(run()).resolves.toEqual({answer: 'Bom dia!', acted: false});
    expect(spoken.join('')).toBe('Bom dia!');
  });

  it('does nothing once cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const {run, engine} = setup([answer], {signal: controller.signal});
    await expect(run()).resolves.toEqual({answer: '', acted: false});
    expect(engine.completion).not.toHaveBeenCalled();
  });
});
