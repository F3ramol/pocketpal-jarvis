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
      task: 'me ajuda com isso',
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
  it('answers a simple question in one turn, without touching the phone', async () => {
    const {run, act, sent, spoken} = setup([answer]);
    await expect(run()).resolves.toEqual({answer: 'Entrei.', acted: false});
    expect(sent).toHaveLength(1);
    expect(act).not.toHaveBeenCalled();
    expect(spoken.join('')).toBe('Entrei.');
  });

  it('goes by stages when the model chooses the phone, whatever the words', async () => {
    const {run, act, sent} = setup([
      '{"acao":"planejar","entendi":"entrar na conta","responder_no_fim":"nao","etapas":["entrar"]}',
      '{"vejo":"botão Entrar","encaixa":"sim","acao":"tocar","alvo":"1","terminou":"sim"}',
    ]);
    await expect(run()).resolves.toMatchObject({
      answer: 'Pronto.',
      acted: true,
    });
    // The plan came with the choice: one turn to choose, one to act.
    expect(sent).toHaveLength(2);
    expect(act).toHaveBeenLastCalledWith(
      {acao: 'tocar', alvo: '1'},
      expect.any(Function),
    );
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

  it('keeps, shows and erases lasting notes', async () => {
    const notes = notebook();
    const {run} = setup(['{"acao":"guardar","texto":"vaga 12"}'], {notes});
    await expect(run()).resolves.toMatchObject({answer: 'Anotado.'});
    const later = setup(['{"acao":"apagar_nota","numero":"1"}'], {notes});
    await later.run();
    expect(later.sent[0]!.at(-1)!.content).toContain('1. vaga 12');
    expect(notes.kept).toEqual([]);
  });

  it('offers to go on only when an order was stopped', async () => {
    const notes = notebook();
    const chat = setup([answer], {notes});
    await chat.run();
    const format = (i: number, of: typeof chat) =>
      JSON.stringify(of.engine.completion.mock.calls[i]![0].response_format);
    expect(format(0, chat)).not.toContain('continuar');

    notes.saveJob({
      task: 'ver o preço',
      goal: '',
      wantsAnswer: false,
      done: [],
      ahead: ['tocar em Entrar'],
      notes: ['Loja A: 50'],
      added: [],
      at: Date.now(),
    });
    const later = setup(
      [
        '{"acao":"continuar"}',
        '{"vejo":"a","encaixa":"sim","acao":"tocar","alvo":"1","terminou":"sim"}',
      ],
      {notes, task: 'pode seguir'},
    );
    await expect(later.run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(format(0, later)).toContain('continuar');
    expect(later.sent[0]!.at(-1)!.content).toContain(
      'Tarefa parada: ver o preço',
    );
    expect(later.sent[1]!.at(-1)!.content).toContain('- Loja A: 50');
  });

  it('gives up politely after two answers without sense', async () => {
    const {run, sent} = setup(['lixo {']);
    const outcome = await run();
    expect(sent).toHaveLength(2);
    expect(outcome.answer).toContain('Pode repetir');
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
