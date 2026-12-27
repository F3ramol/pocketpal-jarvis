import type {CompletionEngine} from '../../utils/completionTypes';
import type {ActionReport} from '../core/AndroidActions';
import type {Habit} from '../core/habits';
import {Notebook} from '../core/notebook';
import {runJarvisAgent, type AgentOptions} from '../session/agent';

interface Sent {
  messages: Array<{role: string; content: string}>;
  grammar?: string;
}

/** Answers in order; an answer with a number is how sure it was of it. */
const brain = (replies: Array<string | [string, number]>) => {
  const sent: Sent[] = [];
  const engine = {
    completion: jest.fn(async (params: Sent, onToken) => {
      sent.push(params);
      const reply = replies[Math.min(sent.length, replies.length) - 1]!;
      const [text, sure] = Array.isArray(reply) ? reply : [reply, null];
      for (const char of text) {
        onToken?.({content: char});
      }
      return {
        content: text,
        text,
        ...(sure === null
          ? {}
          : {
              completion_probabilities: [
                {
                  content: text,
                  probs: [
                    {tok_str: text, prob: sure},
                    {tok_str: 'pesquisar', prob: 1 - sure},
                  ],
                },
              ],
            }),
      };
    }),
    stopCompletion: jest.fn(async () => {}),
  };
  return {sent, engine: engine as unknown as CompletionEngine};
};

const setup = (
  replies: Array<string | [string, number]>,
  options: Partial<AgentOptions> = {},
  strongReplies?: string[],
) => {
  const fast = brain(replies);
  const strong = brain(strongReplies ?? ['']);
  const spoken: string[] = [];
  const act = jest.fn(
    async (): Promise<ActionReport> => ({
      ok: true,
      message: 'Feito.',
      screen: `App: Teste ${act.mock.calls.length}\n1 [botão] Entrar`,
    }),
  );
  const run = () =>
    runJarvisAgent({
      engine: fast.engine,
      ...(strongReplies ? {strong: async () => ({engine: strong.engine})} : {}),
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
  const last = (sent: Sent) => sent.messages.at(-1)!.content;
  return {run, act, sent: fast.sent, thought: strong.sent, spoken, last};
};

const notebook = () => {
  let page = '';
  return new Notebook(
    () => page,
    next => {
      page = next;
    },
  );
};

describe('runJarvisAgent', () => {
  it('chooses in one word, then talks freely, reading nothing twice', async () => {
    const {run, act, sent, spoken} = setup([
      'conversar',
      'Bom dia!\nTudo bem?',
    ]);
    await expect(run()).resolves.toEqual({
      answer: 'Bom dia! Tudo bem?',
      acted: false,
    });
    expect(sent).toHaveLength(2);
    // Only the word is forced; the answer is not.
    expect(sent[0]!.grammar).toMatch(/^root ::= "conversar" \| "pesquisar"/);
    expect(sent[1]!.grammar).toBeUndefined();
    expect(sent[1]!.messages.slice(0, 2)).toEqual(sent[0]!.messages);
    expect(act).not.toHaveBeenCalled();
    expect(spoken.join('')).toBe('Bom dia! Tudo bem?');
  });

  it('plans freely and acts when the phone is chosen', async () => {
    const {run, act, sent} = setup(['fazer', '1. entrar', 'tocar 1; fim']);
    await expect(run()).resolves.toMatchObject({
      answer: 'Pronto.',
      acted: true,
      action: 'fazer entrar',
    });
    expect(sent).toHaveLength(3);
    expect(sent[1]!.grammar).toBeUndefined();
    expect(act).toHaveBeenLastCalledWith(
      {acao: 'tocar', alvo: '1'},
      expect.any(Function),
    );
  });

  it('fills a recipe with the words of the order', async () => {
    const runRecipe = jest.fn(async () => ({
      kind: 'done' as const,
      text: 'Aqui está o caminho.',
    }));
    const {run, spoken} = setup(['rota', 'centro'], {
      runRecipe,
      task: 'caminho pro centro',
    });
    await expect(run()).resolves.toEqual({
      answer: 'Aqui está o caminho.',
      acted: true,
      action: 'rota centro',
    });
    expect(spoken).toEqual(['Aqui está o caminho.']);
  });

  it('drops a recipe that has nothing to do with the order', async () => {
    const runRecipe = jest.fn();
    const {run} = setup(
      ['rota', 'Shopping Norte', 'abrir o Firefox', 'abrir Firefox; fim'],
      {runRecipe, task: 'usa o Firefox'},
    );
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(runRecipe).not.toHaveBeenCalled();
  });

  it('shows earlier actions as actions, and keeps the roles in turn', async () => {
    const action = 'rota centro';
    const {run, sent} = setup(['conversar', 'Oi.'], {
      history: [
        {user: 'me leva ao centro', answer: 'Abri.', action},
        {user: 'valeu', answer: 'De nada.'},
        // Written by an older version: not a format to copy.
        {user: 'antigo', answer: 'Feito.', action: '{"acao":"ligar"}'},
        {user: 'antigo', answer: 'Feito.', action: 'ligar Ana'},
      ],
    });
    await run();
    const {messages} = sent[0]!;
    expect(messages.map(m => m.role).join(' ')).toBe(
      'system user assistant user assistant user',
    );
    expect(messages[2]!.content).toBe(action);
    expect(messages[3]!.content).toBe('(Resultado: Abri.)\nvaleu');
    expect(messages[4]!.content).toBe('De nada.');
  });

  it('keeps, shows and erases notes, and knows the person', async () => {
    const notes = notebook();
    const first = setup(['anotar', 'vaga 12'], {notes});
    await expect(first.run()).resolves.toMatchObject({
      answer: 'Anotei: vaga 12.',
    });
    expect(first.sent[0]!.grammar).not.toContain('apagar');
    await setup(['anotar', 'minha mãe é a Maria'], {notes}).run();
    const later = setup(['apagar', '1'], {notes});
    await later.run();
    expect(later.last(later.sent[0]!)).toContain('1. vaga 12');
    expect(later.last(later.sent[0]!)).toContain('mãe: Maria');
    expect(notes.kept).toEqual([]);
  });

  it('offers to go on only when an order was stopped', async () => {
    const notes = notebook();
    const chat = setup(['conversar', 'Oi.'], {notes});
    await chat.run();
    expect(chat.sent[0]!.grammar).not.toContain('continuar');
    notes.saveJob({
      task: 'ver o preço',
      wantsAnswer: false,
      done: [],
      ahead: ['tocar em Entrar'],
      notes: ['Loja A: 50'],
      added: [],
      at: Date.now(),
    });
    const later = setup(['continuar', 'tocar 1; fim'], {
      notes,
      task: 'pode seguir',
    });
    await expect(later.run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(later.last(later.sent[0]!)).toContain('Tarefa parada: ver o preço');
    expect(later.last(later.sent[1]!)).toContain('- Loja A: 50');
  });

  it('says so when nothing came out, and accepts any engine', async () => {
    await expect(setup(['']).run()).resolves.toMatchObject({
      answer: expect.stringContaining('Pode repetir'),
    });
    // One that ignores the grammar just talks.
    await expect(setup(['Bom dia!']).run()).resolves.toEqual({
      answer: 'Bom dia!',
      acted: false,
    });
  });

  it('asks the person when something is missing, once', async () => {
    const askPerson = jest.fn(async () => 'a azul');
    const {run, sent, last} = setup(
      ['perguntar', 'Qual delas?', 'conversar', 'Certo, a azul.'],
      {askPerson, task: 'escolhe a camisa'},
    );
    await expect(run()).resolves.toMatchObject({answer: 'Certo, a azul.'});
    expect(askPerson).toHaveBeenCalledWith('Qual delas?');
    expect(last(sent[2]!)).toContain('escolhe a camisa (Qual delas? a azul)');
    expect(sent[2]!.grammar).not.toContain('perguntar');
  });

  const tilapia = {
    title: 'Criação de tilápia',
    url: 'https://peixes.example/alevino',
    text: 'O alevino de tilápia pesa cerca de 1 grama. O adulto passa de 500 gramas.',
  };
  const question = 'qual o peso de uma tilápia bebê';

  it('searches by itself and says what it found, touching no app', async () => {
    const search = jest.fn(async () => [tilapia]);
    const {run, act, sent, spoken, last} = setup(
      ['pesquisar', '"peso tilápia bebê"', 'Pesa cerca de 1 grama.'],
      {task: question, searchTools: {search, read: jest.fn()}},
    );
    await expect(run()).resolves.toEqual({
      answer: 'Pesa cerca de 1 grama.',
      acted: false,
      action: 'pesquisar peso tilápia bebê',
    });
    expect(search).toHaveBeenCalledWith('peso tilápia bebê', expect.anything());
    expect(act).not.toHaveBeenCalled();
    expect(last(sent[2]!)).toContain('alevino de tilápia pesa cerca de 1');
    expect(spoken.join('')).toBe('Pesa cerca de 1 grama.');
  });

  it('never speaks a number that was not found', async () => {
    const {run, thought, last} = setup(
      ['pesquisar', 'peso tilápia', 'Pesa 40 gramas.'],
      {
        task: question,
        searchTools: {search: async () => [tilapia], read: jest.fn()},
      },
      ['Pesa 40 gramas mesmo.'],
    );
    const {answer} = await run();
    // The strong one was called because the fast one made a number up.
    expect(thought).toHaveLength(1);
    expect(last(thought[0]!)).toContain('40 não está no que foi achado');
    expect(answer).toBe(
      'Achei isto: Criação de tilápia: O alevino de tilápia pesa cerca de 1 grama.',
    );
  });

  it('opens the pages when the summaries do not answer', async () => {
    const read = jest.fn(async () => tilapia);
    const {run} = setup(
      ['pesquisar', 'tilápia', 'Não achei.', 'Cerca de 1 grama.'],
      {
        task: question,
        searchTools: {
          search: async () => [{...tilapia, text: 'Tudo sobre peixes.'}],
          read,
        },
      },
    );
    await expect(run()).resolves.toMatchObject({answer: 'Cerca de 1 grama.'});
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('offline, sends nothing and answers from the strong model', async () => {
    const search = jest.fn();
    const {run, sent, spoken} = setup(
      ['pesquisar'],
      {task: question, web: false, searchTools: {search, read: jest.fn()}},
      ['Cerca de 1 grama.'],
    );
    await expect(run()).resolves.toEqual({
      answer: 'De memória, sem internet: Cerca de 1 grama.',
      acted: false,
    });
    expect(search).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
    expect(spoken.join('')).toBe('De memória, sem internet: Cerca de 1 grama.');
  });

  it('says so when the search fails and there is no strong model', async () => {
    const search = jest.fn(async () => {
      throw new Error('Network request failed');
    });
    const {run} = setup(['pesquisar', 'dólar hoje'], {
      searchTools: {search, read: jest.fn()},
    });
    await expect(run()).resolves.toMatchObject({
      answer: expect.stringContaining('internet'),
    });
  });

  it('leaves the sums to the code', async () => {
    await expect(setup(['calcular', '15% de 80']).run()).resolves.toMatchObject(
      {
        answer: 'Dá 12.',
      },
    );
    const odd = setup(['calcular', 'a vida', 'Não sei.']);
    await expect(odd.run()).resolves.toMatchObject({answer: 'Não sei.'});
  });

  it('calls the strong model only for what is hard or in doubt', async () => {
    const easy = setup([['conversar', 0.9], 'Oi!'], {}, ['x']);
    await easy.run();
    expect(easy.thought).toHaveLength(0);

    const hard = setup(['pensar'], {}, ['Porque sim.']);
    await expect(hard.run()).resolves.toMatchObject({answer: 'Porque sim.'});
    expect(hard.sent).toHaveLength(1);

    const doubt = setup([['fazer', 0.2], 'Oi!'], {}, ['conversar']);
    await expect(doubt.run()).resolves.toMatchObject({answer: 'Oi!'});
    expect(doubt.thought).toHaveLength(1);

    // Without a strong one the option is not even there.
    const alone = setup(['conversar', 'Oi!']);
    await alone.run();
    expect(alone.sent[0]!.grammar).not.toContain('pensar');
  });

  it('goes on with the fast one when the strong one cannot be loaded', async () => {
    const {run} = setup(['pensar', 'Acho que sim.'], {
      strong: async () => null,
    });
    await expect(run()).resolves.toMatchObject({answer: 'Acho que sim.'});
  });

  const habit = (extra: Partial<Habit> = {}): Habit => ({
    order: 'abre a loja e entra',
    steps: [
      {acao: 'abrir_app', app: 'Loja'},
      {acao: 'tocar', alvo: 'Entrar'},
    ],
    wantsAnswer: false,
    used: 1,
    at: 0,
    ...extra,
  });
  const book = (all: Habit[]) => ({all, learn: jest.fn(), forget: jest.fn()});

  it('repeats a way that worked without asking any model', async () => {
    const habits = book([habit()]);
    const {run, act, sent} = setup([''], {
      task: 'Abre a loja e entra.',
      habits,
    });
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(sent).toHaveLength(0);
    expect(act).toHaveBeenCalledTimes(2);
    expect(habits.learn).toHaveBeenCalledWith(
      expect.objectContaining({used: 2}),
    );
  });

  it('forgets a way that no longer works, and thinks from there', async () => {
    const habits = book([habit()]);
    const act = jest
      .fn(async () => ({ok: true, message: 'Feito.', screen: 'App: Outra'}))
      .mockResolvedValueOnce({
        ok: false,
        message: 'Não há app.',
        screen: 'App: X',
      });
    const {run, sent, last} = setup(['fazer', 'voltar'], {
      task: 'abre a loja e entra',
      habits,
      act,
    });
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(habits.forget).toHaveBeenCalledWith(habits.all[0]);
    expect(last(sent[1]!)).toContain('Já feito: Não há app.');
  });

  it('forgets a way when the same order comes again at once', async () => {
    const habits = book([habit({at: Date.now()})]);
    const {run, sent} = setup(['conversar', 'Oi.'], {
      task: 'abre a loja e entra',
      habits,
    });
    await run();
    expect(habits.forget).toHaveBeenCalled();
    expect(sent).toHaveLength(2);
  });

  it('does nothing once cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const {run, sent} = setup(['x'], {signal: controller.signal});
    await expect(run()).resolves.toEqual({answer: '', acted: false});
    expect(sent).toHaveLength(0);
  });
});
