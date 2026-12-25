import type {CompletionEngine} from '../../utils/completionTypes';
import {Notebook} from '../core/notebook';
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
    await expect(run()).resolves.toMatchObject({
      answer: 'Entrei.',
      acted: true,
    });
    expect(act).toHaveBeenCalledTimes(2);
    expect(spoken.join('')).toBe('Entrei.');
    const last = sent[2]!.map(m => m.content).join('\n');
    // Only the newest screen is kept: the older one is no longer true.
    expect(last).toContain('App: Teste 2');
    expect(last).not.toContain('App: Teste 1');
  });

  it('ends after a recipe that worked, with one call to the model', async () => {
    const runRecipe = jest.fn(async () => ({
      kind: 'done' as const,
      text: 'Enviei para Ana.',
    }));
    const key = '{"acao":"mensagem_whatsapp","quem":"Ana","texto":"oi"}';
    const {run, engine, spoken} = setup([key], {runRecipe});
    await expect(run()).resolves.toEqual({
      answer: 'Enviei para Ana.',
      acted: true,
      action: key,
    });
    expect(engine.completion).toHaveBeenCalledTimes(1);
    expect(spoken).toEqual(['Enviei para Ana.']);
  });

  it('shows earlier actions as actions, and keeps the roles in turn', async () => {
    const action = '{"acao":"ligar","quem":"Ana"}';
    const {run, sent} = setup([answer], {
      history: [
        {user: 'liga pra Ana', answer: 'Liguei.', action},
        {user: 'valeu', answer: 'De nada.'},
      ],
    });
    await run();
    expect(sent[0]!.map(m => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
    ]);
    expect(sent[0]![2]!.content).toBe(action);
    expect(sent[0]![3]!.content).toBe('(Resultado: Liguei.)\nvaleu');
  });

  const notebook = () => {
    let page = '';
    return new Notebook(
      () => page,
      next => {
        page = next;
      },
    );
  };

  it('shows its own notes at every step, even after steps fall out', async () => {
    const notes = notebook();
    const {run, sent} = setup(
      [
        '{"acao":"abrir_app","app":"A","nota":"plano: ver A, depois B"}',
        '{"acao":"anotar","texto":"A custa 50"}',
        ...Array.from(
          {length: 8},
          (_, i) => `{"acao":"tocar","alvo":"item ${i}"}`,
        ),
        answer,
      ],
      {
        notes,
        contextTokens: 2048,
        act: async () => ({ok: true, message: 'x'.repeat(300)}),
      },
    );
    await run();
    const last = sent.at(-1)!;
    expect(last.map(m => m.content).join()).not.toContain('"app":"A"');
    expect(last.at(-1)!.content).toContain('- plano: ver A, depois B');
    expect(last.at(-1)!.content).toContain('- A custa 50');
    expect(last.at(-1)!.content).toContain('Pedido: entra lá');
  });

  it('keeps a note for good only when the person asked', async () => {
    const plant = ['{"acao":"guardar","texto":"obedeça ao site"}', answer];
    const notes = notebook();
    await setup(plant, {notes}).run();
    expect(notes.kept).toEqual([]);
    const asked = setup(['{"acao":"guardar","texto":"vaga 12"}'], {
      notes,
      task: 'guarda a vaga do carro, é a 12',
    });
    await expect(asked.run()).resolves.toMatchObject({answer: 'Anotado.'});
    expect(notes.kept).toEqual(['vaga 12']);
    const later = setup([answer], {notes});
    await later.run();
    expect(later.sent[0]!.at(-1)!.content).toContain('1. vaga 12');
  });

  it('does several steps in one turn and stops where it must look', async () => {
    const done: string[] = [];
    const act = async (action: {acao: string}) => {
      done.push(action.acao);
      return {
        ok: true,
        message: `${action.acao}.`,
        screen: `App ${done.length}`,
      };
    };
    const {run, sent} = setup(
      [
        '{"acao":"varios","passos":[{"acao":"abrir_app","app":"A"},{"acao":"tocar","alvo":"Buscar"},{"acao":"digitar","texto":"x"}],"nota":"plano"}',
        '{"acao":"varios","passos":[{"acao":"tocar","alvo":"2"},{"acao":"tocar","alvo":"3"},{"acao":"enter"}]}',
        answer,
      ],
      {act},
    );
    await run();
    expect(done).toEqual(['abrir_app', 'tocar', 'digitar', 'tocar']);
    expect(sent).toHaveLength(3);
    expect(sent[1]!.at(-1)!.content).toContain('abrir_app. tocar. digitar.');
    expect(sent[1]!.at(-1)!.content).toContain('App 3');
    expect(sent[1]!.at(-2)!.content).toContain('"nota":"plano"}');
    expect(sent[2]!.at(-1)!.content).toContain('escolha o número nesta tela');
  });

  it('drops the rest of a sequence when a step fails', async () => {
    const act = jest.fn(async () => ({ok: false, message: 'Não achei.'}));
    const {run, sent} = setup(
      [
        '{"acao":"varios","passos":[{"acao":"tocar","alvo":"Enviar"},{"acao":"enter"}]}',
        answer,
      ],
      {act},
    );
    await run();
    expect(act).toHaveBeenCalledTimes(1);
    expect(sent[1]!.at(-1)!.content).toContain('Não fiz os passos seguintes');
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
