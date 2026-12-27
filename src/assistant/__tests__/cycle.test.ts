import type {CompletionEngine} from '../../utils/completionTypes';
import type {ActionReport} from '../core/AndroidActions';
import {pausedJob} from '../core/job';
import {Notebook} from '../core/notebook';
import type {AndroidAction} from '../core/protocol';
import type {AgentOptions} from '../session/agent';
import {runCycle, type CycleExtra} from '../session/cycle';

jest.mock('../core/AndroidActions', () => ({
  getApps: jest.fn(async () => [{packageName: 'loja', label: 'Loja'}]),
  runAndroidAction: jest.fn(),
}));

interface Sent {
  messages: Array<{role: string; content: string}>;
  grammar?: string;
}

type Reply = string | {text: string; probs: Array<[string, number]>};

/** Answers in order; the last one is repeated. */
const brain = (replies: Reply[]) => {
  const sent: Sent[] = [];
  const engine = {
    completion: jest.fn(async (params: Sent) => {
      sent.push(params);
      const reply = replies[Math.min(sent.length, replies.length) - 1]!;
      const text = typeof reply === 'string' ? reply : reply.text;
      return {
        content: text,
        text,
        ...(typeof reply === 'string'
          ? {}
          : {
              completion_probabilities: [
                {
                  content: text,
                  probs: reply.probs.map(([tok_str, prob]) => ({
                    tok_str,
                    prob,
                  })),
                },
              ],
            }),
      };
    }),
    stopCompletion: jest.fn(async () => {}),
  };
  return {sent, engine: engine as unknown as CompletionEngine};
};

const home = 'App: Início\n1 [botão] Loja\n2 [botão] Fotos\n3 [botão] Relógio';
const shop =
  'App: Loja\n1 [campo] Buscar produtos\n2 [botão] Carrinho\n3 [botão em cima] Menu\n4 [botão embaixo] Conta';
const results =
  'App: Loja\n1 [campo] Buscar produtos = "arroz"\n2 [botão] Arroz Bom 5 kg\n3 [texto] R$ 27,90\n4 [botão] Filtrar';

/** What each action shows; anything else leaves the screen as it is. */
type Phone = Record<string, string | Partial<ActionReport>>;

const setup = (
  replies: Reply[],
  phone: Phone = {},
  options: Partial<AgentOptions> = {},
  fastReplies?: string[],
) => {
  const chooser = brain(replies);
  const voice = brain(fastReplies ?? ['']);
  let screen = options.progress?.screen ?? home;
  const done: AndroidAction[] = [];
  const act = async (action: AndroidAction): Promise<ActionReport> => {
    if (action.acao === 'ler_tela') {
      return {ok: true, message: 'Tela lida.', screen};
    }
    done.push(action);
    const target =
      'alvo' in action
        ? screen
            .split('\n')
            .find(line => line.startsWith(`${action.alvo} [`))
            ?.replace(/^.*?\] /, '')
        : '';
    const next =
      phone[`${action.acao} ${target}`.trim()] ?? phone[action.acao] ?? {};
    const report = typeof next === 'string' ? {screen: next} : next;
    screen = report.screen ?? screen;
    const message = `Fiz ${action.acao}${target ? ` em "${target}"` : ''}.`;
    return {ok: true, message, screen, ...report};
  };
  let page = '';
  const notes = new Notebook(
    () => page,
    next => {
      page = next;
    },
  );
  const said: string[] = [];
  const spoken: string[] = [];
  const shown: AndroidAction[] = [];
  const habits = {all: [], learn: jest.fn(), forget: jest.fn()};
  const run = (word = 'fazer', extra: CycleExtra = {}) =>
    runCycle(
      {
        engine: fastReplies ? voice.engine : chooser.engine,
        ...(fastReplies
          ? {strong: async () => ({engine: chooser.engine})}
          : {}),
        signal: new AbortController().signal,
        task: 'procura arroz na Loja',
        history: [],
        contextTokens: 4096,
        confirm: async () => false,
        onAnswer: delta => said.push(delta),
        onSay: text => spoken.push(text),
        onAction: action => shown.push(action),
        notes,
        habits,
        act: act as AgentOptions['act'],
        ...options,
      },
      extra.resume
        ? extra
        : {
            chosen: {before: [{role: 'user', content: 'pedido'}], word},
            ...extra,
          },
    );
  const asked = (i: number) => chooser.sent[i]!.messages.at(-1)!.content;
  return {
    run,
    sent: chooser.sent,
    voice: voice.sent,
    asked,
    done,
    spoken,
    shown,
    said,
    notes,
    habits,
  };
};

describe('runCycle', () => {
  it('looks, chooses a number, touches and compares until it is done', async () => {
    const {run, sent, asked, done, shown, habits, notes} = setup(
      ['1', '1', 'arroz', 'pronto'],
      {'tocar Loja': shop, digitar: results},
    );
    await expect(run()).resolves.toEqual({
      answer: 'Pronto.',
      acted: true,
      action: 'fazer',
    });
    expect(done).toEqual([
      {acao: 'tocar', alvo: '1'},
      // A search box is typed in and confirmed at once.
      {acao: 'digitar', texto: 'arroz', alvo: '1'},
      {acao: 'enter'},
    ]);
    // It is held to what exists on the screen.
    expect(sent[0]!.grammar).toContain('"1" | "2" | "3"');
    expect(sent[0]!.grammar).not.toContain('"4"');
    expect(asked(0)).toContain('Pedido da pessoa: "procura arroz na Loja"');
    expect(asked(1)).toContain('1. Fiz tocar em "Loja".');
    // The person hears the words of the item, never its number.
    expect(shown[0]).toEqual({acao: 'tocar', alvo: 'Loja'});
    expect(habits.learn).not.toHaveBeenCalled();
    expect(notes.job).toBeNull();
  });

  it('reads again only what changed in the same place', async () => {
    const {run, sent, asked} = setup(
      ['4', '2', 'pronto', 'nao'],
      {
        'tocar Loja': shop,
        abrir_app: shop,
        'tocar Conta': `${shop}\n5 [botão] Sair`,
        'tocar Carrinho': 'App: Loja\n1 [texto] Vazio',
      },
      {
        progress: {ok: true, message: 'Abri a Loja.', screen: shop},
        task: 'abre a conta',
      },
    );
    // The screen the fast command left is where it starts.
    const {answer} = await run();
    expect(answer).toBe('Pronto.');
    expect(asked(1)).toContain('Apareceu:\n5 Sair');
    expect(asked(1)).not.toContain('Carrinho');
    // The same conversation goes on, so the engine reads nothing twice.
    expect(sent[1]!.messages.slice(0, sent[0]!.messages.length)).toEqual(
      sent[0]!.messages,
    );
    // Another place is told from the beginning, over the same start.
    expect(asked(2)).toContain('Tela: Loja\n1 Vazio');
    expect(sent[2]!.messages.length).toBeLessThan(sent[1]!.messages.length);
  });

  it('lets the strong one choose and the light one speak', async () => {
    const {run, sent, voice, spoken} = setup(
      ['1', 'pronto'],
      {'tocar Loja': shop},
      {task: 'abre a Loja'},
      [
        'Vou abrir a Loja para você.',
        'Estou tocando na Loja agora.',
        'Pronto, a Loja está aberta.',
      ],
    );
    const {answer} = await run();
    // The strong one wrote only a number and a word.
    expect(sent).toHaveLength(2);
    expect(voice).toHaveLength(3);
    expect(spoken).toEqual([
      'Vou abrir a Loja para você.',
      'Estou tocando na Loja agora.',
    ]);
    expect(answer).toBe('Pronto, a Loja está aberta.');
  });

  it('does not speak what the light one made up', async () => {
    const {run, spoken} = setup(
      ['1', 'pronto'],
      {'tocar Loja': shop},
      {task: 'abre a Loja'},
      ['Vou comprar passagens baratas.', 'Estou feliz hoje.', 'Pronto, 90%.'],
    );
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(spoken).toEqual(['Tocando em Loja.']);
  });

  it('asks with context, from a few words of the strong one', async () => {
    const askPerson = jest.fn(async () => 'Não entendi.');
    const {run, sent} = setup(
      ['perguntar', 'qual tipo de arroz', '1', 'pronto', 'nao'],
      {'tocar Loja': shop},
      {askPerson},
      ['Vou procurar arroz.', 'Que tipo de arroz eu procuro na Loja?', 'x'],
    );
    await run();
    expect(askPerson).toHaveBeenCalledWith(
      'Que tipo de arroz eu procuro na Loja?',
    );
    // Not understanding the question is no answer to it.
    expect(JSON.stringify(sent[2]!.messages)).not.toContain('Não entendi');
    expect(sent[2]!.grammar).not.toContain('perguntar');
  });

  it('says something at once even with only one model', async () => {
    const {run, spoken} = setup(['1', 'pronto'], {'tocar Loja': shop});
    await run();
    expect(spoken).toEqual(['Deixa comigo.', 'Tocando em Loja.']);
  });

  it('answers from what was found, and learns the way', async () => {
    const {run, said, habits, asked} = setup(
      ['abrir Loja', '1', 'arroz', 'pronto', 'nao', 'Custa 27,90 reais.'],
      {abrir_app: shop, enter: results, digitar: shop},
      {task: 'vê o preço do arroz na Loja'},
    );
    await expect(run('ver')).resolves.toMatchObject({
      answer: 'Custa 27,90 reais.',
      action: 'ver',
    });
    expect(asked(5)).toContain('R$ 27,90');
    expect(said.join('')).toBe('Custa 27,90 reais.');
    expect(habits.learn).toHaveBeenCalledWith(
      expect.objectContaining({wantsAnswer: true}),
    );
  });

  it('goes back when a part of the order was left out', async () => {
    const {run, asked, done} = setup(
      ['1', 'pronto', 'sim', '2', 'pronto'],
      {'tocar Loja': shop, 'tocar Carrinho': 'App: Loja\n1 [texto] Vazio'},
      {task: 'abre a Loja e depois o Carrinho'},
    );
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(asked(2)).toContain('Não vi isto no que foi feito');
    expect(asked(3)).toContain('ainda falta uma parte');
    expect(done).toHaveLength(2);
  });

  it('takes a button that does nothing out of the list', async () => {
    const {run, sent, asked} = setup(['2', '2', '1', 'pronto'], {
      'tocar Loja': shop,
    });
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(asked(1)).toContain('nada mudou na tela');
    expect(sent[1]!.grammar).toContain('"2"');
    expect(sent[2]!.grammar).not.toContain('"2"');
  });

  it('stops by itself when it is going in circles, and can go on', async () => {
    const {run, notes, sent} = setup(['baixo', 'cima', 'baixo', 'lado', '1']);
    const {answer} = await run();
    expect(answer).toContain('fiquei rodando no mesmo lugar');
    expect(sent.length).toBeLessThan(12);
    const job = pausedJob(notes.job)!;
    expect(job.task).toBe('procura arroz na Loja');

    const later = setup(
      ['1', 'pronto', 'nao'],
      {'tocar Loja': shop},
      {
        task: 'agora vai',
      },
    );
    await expect(later.run('', {resume: job})).resolves.toMatchObject({
      answer: 'Pronto.',
    });
    expect(later.asked(0)).toContain('procura arroz na Loja');
    expect(later.asked(0)).toContain('Depois ela disse: "agora vai"');
    expect(later.spoken).toEqual([
      'Continuando de onde parei.',
      'Tocando em Loja.',
    ]);
  });

  it('asks which one when two answer to the same name', async () => {
    const people =
      'App: Zap\n1 [botão] Ana Paula\n2 [botão] Ana Souza\n3 [botão] Bia';
    const askPerson = jest.fn(async () => 'a Souza');
    const {run, done} = setup(
      [{text: '1', probs: [['1', 0.5], ['2', 0.45]]}, 'pronto', 'nao'], // prettier-ignore
      {tocar: 'App: Zap\n1 [campo] Mensagem'},
      {
        askPerson,
        task: 'abre a conversa da Ana',
        progress: {ok: true, message: 'Zap aberto.', screen: people},
      },
    );
    await run();
    expect(askPerson).toHaveBeenCalledWith('É Ana Paula ou Ana Souza?');
    expect(done).toEqual([{acao: 'tocar', alvo: '2'}]);
  });

  it('leaves the phone alone when the order was not for it', async () => {
    const talk = jest.fn(async () => ({answer: 'Oi!', acted: false}));
    const {run, done} = setup(['conversar']);
    await expect(run('fazer', {talk})).resolves.toMatchObject({answer: 'Oi!'});
    expect(done).toEqual([]);
  });

  it('obeys a no, and does not try again', async () => {
    const {run, sent} = setup(['1'], {
      tocar: {ok: false, refused: true, message: 'Não autorizada.'},
    });
    await expect(run()).resolves.toMatchObject({
      answer: 'Tudo bem, deixei como estava.',
    });
    expect(sent).toHaveLength(1);
  });

  it('reads a page, keeps what it found and answers', async () => {
    const {run, notes, asked} = setup(
      ['ler', 'O sol sai às 6.', 'pronto', 'nao', 'Sai às 6 horas.'],
      {ler_pagina: {page: 'App: Jornal\nAmanhã o sol sai às 6 horas.'}},
      {task: 'vê que horas sai o sol'},
    );
    await expect(run('ver')).resolves.toMatchObject({
      answer: 'Sai às 6 horas.',
    });
    expect(notes.draft).toEqual(['O sol sai às 6.']);
    expect(asked(2)).toContain('diga pronto');
  });

  it('does nothing more once cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const {run, done} = setup(['1'], {}, {signal: controller.signal});
    await expect(run()).resolves.toEqual({answer: '', acted: false});
    expect(done).toEqual([]);
  });
});
