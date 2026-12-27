import type {CompletionEngine} from '../../utils/completionTypes';
import type {ActionReport} from '../core/AndroidActions';
import {pausedJob, type Job} from '../core/job';
import {Notebook} from '../core/notebook';
import type {AgentOptions} from '../session/agent';
import {runStages} from '../session/stages';

type Sent = {
  messages: Array<{role: string; content: string}>;
  grammar: string;
};

const plan = (answer: 'sim' | 'nao', ...stages: string[]) =>
  `${answer === 'sim' ? 'ver' : 'fazer'} ${stages.join('\n')}`;

type Probs = Array<{
  content: string;
  probs: Array<{tok_str: string; prob: number}>;
}>;

const setup = (
  [first, ...others]: string[],
  options: Partial<AgentOptions> = {},
  reports: Record<string, Partial<ActionReport>> = {},
) => {
  // The kind of order was already chosen when the stages begin.
  const kind = /^(?:ver|fazer) /.exec(first!)?.[0].trim();
  const replies = [kind ? first!.slice(kind.length + 1) : first!, ...others];
  const sent: Sent[] = [];
  let doubts: Record<string, Probs> = {};
  const engine = {
    completion: jest.fn(async (params: Sent) => {
      sent.push(params);
      const reply = replies[Math.min(sent.length, replies.length) - 1]!;
      return {
        content: reply,
        text: reply,
        completion_probabilities: doubts[reply],
      };
    }),
    stopCompletion: jest.fn(async () => {}),
  };
  let page = '';
  const notes = new Notebook(
    () => page,
    next => {
      page = next;
    },
  );
  const done: string[] = [];
  const act = async (action: {acao: string}): Promise<ActionReport> => {
    done.push(action.acao);
    return {
      ok: true,
      message: `${action.acao} feito.`,
      screen: `App: Tela ${done.length}`,
      ...reports[action.acao],
    };
  };
  const spoken: string[] = [];
  const run = (resume: Job | null = null) =>
    runStages(
      {
        engine: engine as unknown as CompletionEngine,
        signal: new AbortController().signal,
        task: 'abre o jornal e me diz as notícias',
        history: [],
        contextTokens: 4096,
        confirm: async () => false,
        onAnswer: delta => spoken.push(delta),
        onAction: () => {},
        notes,
        act,
        ...options,
      },
      kind && !resume
        ? {before: [{role: 'user', content: 'pedido'}], word: kind}
        : null,
      resume,
    );
  const doubt = (all: Record<string, Probs>) => {
    doubts = all;
  };
  const text = (i: number) => sent[i]!.messages.at(-1)!.content;
  const format = (i: number) => sent[i]!.grammar;
  return {run, sent, text, format, done, spoken, notes, doubt};
};

describe('runStages', () => {
  it('plans, goes stage by stage and answers from the page', async () => {
    const {run, text, format, done, spoken} = setup(
      [
        plan('sim', 'abrir o jornal', 'ler as notícias', 'dizer as notícias'),
        'site jornal; fim',
        'ler; fim',
        'falar Choveu.',
      ],
      {},
      {ler_pagina: {page: 'Choveu muito ontem', screen: undefined}},
    );
    await expect(run()).resolves.toMatchObject({
      answer: 'Choveu.',
      acted: true,
    });
    expect(done).toEqual(['ler_tela', 'abrir_site', 'ler_pagina']);
    expect(text(1)).toContain('1 [AGORA] abrir o jornal');
    expect(text(2)).toContain('1 [feita] abrir o jornal');
    expect(text(2)).toContain('2 [AGORA] ler as notícias');
    expect(text(3)).toContain('Choveu muito ontem');
    // It cannot give an answer before the last stage.
    expect(format(1)).not.toContain('falar');
    expect(format(3)).toContain('falar');
    expect(spoken.join('')).toBe('Choveu.');
  });

  it('rewrites only the stages ahead when something unexpected shows', async () => {
    const {run, text} = setup(
      [
        plan('nao', 'abrir o app', 'tocar em Entrar'),
        'abrir X; fim',
        'trocar fechar o aviso > tocar em Entrar',
        'tocar Fechar; fim',
        'tocar Entrar; fim',
      ],
      {task: 'abre o app e entra'},
    );
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(text(3)).toContain('1 [feita] abrir o app');
    expect(text(3)).toContain('2 [AGORA] fechar o aviso');
    expect(text(3)).toContain('3 tocar em Entrar');
  });

  it('forces another way when a step changes nothing or never ends', async () => {
    const same = {ok: false, message: 'Nada.', screen: 'App: X'};
    const stuck = setup(
      [
        plan('nao', 'tocar em A'),
        'tocar A; fim',
        'tocar A; fim',
        'voltar',
        'voltar; fim',
      ],
      {task: 'toca em A'},
      {tocar: same},
    );
    await expect(stuck.run()).resolves.toMatchObject({answer: 'Pronto.'});
    // Another way is thought out freely, not picked from a list.
    expect(stuck.format(3)).toBeUndefined();
    expect(stuck.text(3)).toContain('nada mudou');

    const endless = setup([plan('nao', 'chegar ao fim'), 'rolar baixo'], {
      task: 'rola a tela toda',
    });
    await endless.run();
    expect(endless.text(4)).toContain('não está terminando');
    expect(endless.sent.length).toBeLessThan(45);
  });

  it('notes what a page said when other stages still come', async () => {
    const {run, notes, text} = setup(
      [
        plan(
          'sim',
          'ler o preço',
          'abrir a outra loja',
          'ler lá',
          'dizer o menor',
        ),
        'ler; fim',
        'Loja A: 50',
        'abrir B; fim',
        'ler; fim',
        'falar A.',
      ],
      {},
      {ler_pagina: {page: 'Arroz por 50 reais', screen: undefined}},
    );
    await run();
    expect(notes.draft).toContain('Loja A: 50 (ler o preço)');
    expect(text(5)).toContain('- Loja A: 50 (ler o preço)');
  });

  it('offers only what is really on the screen to be tapped', async () => {
    const screen =
      'App: X\n1 [botão] Entrar\n2 [campo] Nome\n3 [campo secreto] Senha\n4 [texto] Oi';
    const {run, format} = setup(
      [plan('nao', 'entrar'), 'tocar 1; fim'],
      {},
      {ler_tela: {screen}},
    );
    await run();
    expect(format(1)).toContain('target ::= "1" | "2" | "4"');
    expect(format(1)).toContain('box ::= "2"\n');
  });

  it('does not believe a step is done when the screen stayed the same', async () => {
    const same = {screen: 'App: X\n1 [botão] Entrar'};
    const {run, text} = setup(
      [plan('nao', 'entrar', 'sair'), 'tocar 1; fim', 'fim'],
      {},
      {ler_tela: same, tocar: same},
    );
    await run();
    expect(text(2)).toContain('A tela não mudou.');
    expect(text(2)).toContain('1 [AGORA] entrar');
  });

  it('stops at a spoken no', async () => {
    const {run} = setup(
      [plan('nao', 'enviar', 'fechar'), 'tocar Enviar; fim'],
      {task: 'envia a mensagem'},
      {tocar: {ok: false, refused: true}},
    );
    await expect(run()).resolves.toMatchObject({
      answer: 'Tudo bem, deixei como estava.',
    });
  });

  it('always ends, saying where it stopped', async () => {
    const {run, sent} = setup(['fazer entrar', '']);
    await expect(run()).resolves.toMatchObject({
      answer: expect.stringMatching(/^Parei em "entrar": .*continuar\.$/),
    });
    expect(sent.length).toBeLessThan(45);
  });

  it('keeps the window small however long it takes', async () => {
    const {run, sent} = setup(
      [
        plan('nao', ...Array.from({length: 6}, (_, i) => `coisa ${i}`)),
        'tocar x; fim',
      ],
      {contextTokens: 2048, task: 'toca em tudo'},
      {tocar: {screen: 'App: X\n' + '1 [botão] abc\n'.repeat(900)}},
    );
    await run();
    expect(sent.length).toBeGreaterThan(3);
    for (const {messages} of sent.slice(1)) {
      const size = messages.reduce((sum, m) => sum + m.content.length, 0);
      expect(size).toBeLessThanOrEqual((2048 - 400) * 3);
    }
  });

  it('keeps the other stages when it only has to go around something', async () => {
    const {run, text} = setup(
      [
        plan('nao', 'abrir o app', 'tocar em Entrar', 'tocar em Sair'),
        'abrir X; fim',
        'antes fechar o aviso',
        'tocar Fechar; fim',
      ],
      {task: 'abre o app, entra e sai'},
    );
    await run();
    expect(text(3)).toContain('2 [AGORA] fechar o aviso');
    expect(text(3)).toContain('3 tocar em Entrar\n4 tocar em Sair');
  });

  it('says what a step changed on the screen', async () => {
    const list = '1 [botão] Entrar\n2 [botão] Sair\n3 [botão] Ajuda';
    const {run, text} = setup(
      [plan('nao', 'entrar', 'sair'), 'tocar 1', 'voltar; fim'],
      {},
      {
        ler_tela: {screen: `App: X\n${list}`},
        tocar: {screen: `App: X\n${list}\n4 [botão] Permitir localização`},
        voltar: {screen: 'App: Início\n1 [botão] Telefone'},
      },
    );
    await run();
    expect(text(2)).toContain('apareceu "Permitir localização"');
    expect(text(2)).toContain('Nesta etapa você já fez:\n- tocar feito.');
    expect(text(3)).toContain('saiu de X e agora está em Início');
  });

  it('stops offering an item that does nothing', async () => {
    const same = {screen: 'App: X\n1 [botão] Entrar\n2 [botão] Sair'};
    const {run, format, text} = setup(
      [
        plan('nao', 'entrar'),
        'tocar 1; fim',
        'tocar 1; fim',
        'tentar outro botão',
        'voltar; fim',
      ],
      {task: 'entra'},
      {ler_tela: same, tocar: same},
    );
    await run();
    expect(format(2)).toContain('target ::= "1" | "2"');
    expect(format(4)).toContain('target ::= "2"');
    expect(text(4)).toContain('Não adianta tocar aqui em: Entrar.');
    // The stage that did not end gave its place to the new one.
    expect(text(4)).toContain('1 [AGORA] tentar outro botão');
  });

  it('plans again when a name or a number was left out', async () => {
    const {run, sent, text, notes} = setup(
      [
        plan('nao', 'abrir o banco'),
        plan('nao', 'abrir o Maps', 'avisar a Ana'),
        'abrir Maps; fim',
      ],
      {task: 'abre o Maps às 15 e avisa a Ana'},
    );
    await run();
    expect(text(1)).toContain('Não esqueça: Maps, Ana, 15');
    expect(text(2)).toContain('[AGORA] abrir o Maps');
    expect(notes.draft).toContain('Não esquecer: 15');
    expect(sent).toHaveLength(5);
  });

  it('goes on from where it was stopped, with what the person added', async () => {
    const controller = new AbortController();
    const first = setup(
      [
        plan('nao', 'abrir o app', 'tocar em Enviar'),
        'abrir X; fim',
        'tocar A; fim',
      ],
      {
        task: 'abre e envia',
        signal: controller.signal,
        onAction: ({acao}) => acao === 'tocar' && controller.abort(),
      },
    );
    await expect(first.run()).resolves.toMatchObject({answer: ''});
    const job = pausedJob(first.notes.job);
    expect(job).toMatchObject({ahead: ['tocar em Enviar']});

    const second = setup(['tocar B; fim'], {
      task: 'não, o outro botão',
    });
    await expect(second.run(job)).resolves.toMatchObject({answer: 'Pronto.'});
    // No new plan: the first turn is already the stage where it stopped, and
    // the second checks the whole.
    expect(second.sent).toHaveLength(2);
    expect(second.text(1)).toContain('O pedido foi cumprido?');
    expect(second.text(0)).toContain('Pedido: abre e envia');
    expect(second.text(0)).toContain(
      'A pessoa disse depois: não, o outro botão',
    );
    expect(second.text(0)).toContain('1 [feita] abrir o app');
    expect(second.text(0)).toContain('2 [AGORA] tocar em Enviar');
    expect(second.notes.job).toBeNull();
  });

  const claim = 'fim';

  it('may not say a stage is done when nothing was done', async () => {
    const {run, format, text, done} = setup(
      [plan('nao', 'abrir o Maps'), claim, 'olhar', 'abrir Maps; fim'],
      {task: 'abre o Maps'},
    );
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(format(1)).not.toContain('| "fim"');
    expect(text(2)).toContain('Nada foi feito nesta etapa ainda');
    // Looking did not end the stage, and is not offered a second time.
    expect(text(3)).toContain('1 [AGORA] abrir o Maps');
    expect(format(3)).not.toContain('olhar');
    expect(done.at(-1)).toBe('abrir_app');
  });

  it('may say so when the screen shows it or several steps did it', async () => {
    const open = setup(
      [plan('nao', 'abrir o Maps', 'sair dele'), claim, 'voltar; fim'],
      {task: 'abre'},
      {ler_tela: {screen: 'App: Maps\n1 [botão] Entrar'}},
    );
    await open.run();
    expect(open.format(1)).toContain('| "fim"');
    expect(open.text(2)).toContain('2 [AGORA] sair dele');

    const several = setup(
      [
        plan('nao', 'abrir o app', 'pesquisar gatos'),
        'enter; voltar; fim',
        claim,
      ],
      {task: 'pesquisa'},
    );
    await expect(several.run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(several.sent).toHaveLength(4);
  });

  it('never says "Pronto" for an order that touched nothing', async () => {
    const {run, sent} = setup(
      [plan('nao', 'abrir o Maps'), claim, claim, claim, 'fim'],
      {task: 'abre'},
    );
    const outcome = await run();
    expect(outcome.answer).not.toBe('Pronto.');
    // Nor does the empty plan stay behind as an example.
    expect(outcome.action).toBeUndefined();
    expect(sent.length).toBeLessThan(45);
  });

  it('lets a plan that was a mistake end in an answer, once stuck', async () => {
    const {run, format, done} = setup(
      [plan('nao', 'pensar'), 'olhar', claim, claim, 'nao', 'Paris.'],
      {task: 'qual é a capital'},
    );
    const outcome = await run();
    expect(outcome.answer).toBe('Paris.');
    expect(outcome.action).toBeUndefined();
    expect(format(1)).not.toContain('falar');
    expect(format(4)).toBe('root ::= "sim" | "nao"');
    expect(done).toEqual(['ler_tela', 'ler_tela']);
  });

  it('does an obvious stage at once, and asks nothing', async () => {
    const {run, sent, done} = setup(
      [plan('nao', 'voltar', 'entrar'), 'tocar Entrar; fim'],
      {task: 'volta e entra'},
    );
    await expect(run()).resolves.toMatchObject({
      answer: 'Pronto.',
      action: 'fazer voltar > entrar',
    });
    expect(done).toEqual(['ler_tela', 'voltar', 'tocar']);
    expect(sent).toHaveLength(3);
  });

  it('never leaves the app to search inside it', async () => {
    const {run, done} = setup(
      [plan('nao', 'pesquisar arroz'), 'digitar arroz; enter; fim'],
      {task: 'pesquisa arroz aqui'},
    );
    await run();
    expect(done).toEqual(['ler_tela', 'digitar', 'enter']);
  });

  it('acts first, and may rethink only after a reason, once in a row', async () => {
    const {run, format} = setup(
      [
        plan('nao', 'entrar', 'sair'),
        'tocar A',
        'antes fechar o aviso',
        'tocar B; fim',
      ],
      {task: 'entra e sai'},
    );
    await run();
    expect(format(1)).not.toContain('antes');
    expect(format(2)).toContain('antes');
    expect(format(3)).not.toContain('antes');
  });

  it('searches in the middle of an order and keeps what it found', async () => {
    const {run, done, text, notes} = setup(
      [
        plan('nao', 'achar o preço do dólar', 'escrever para a Ana'),
        'pesquisar preço dólar hoje',
        'O dólar está em 5,20.',
        'digitar 5,20; fim',
      ],
      {
        task: 'vê o dólar e escreve pra Ana',
        searchTools: {
          search: async () => [
            {
              title: 'Dólar',
              url: 'https://x.example',
              text: 'Dólar a R$ 5,20.',
            },
          ],
          read: jest.fn(),
        },
      },
    );
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(done).toEqual(['ler_tela', 'digitar']);
    expect(notes.draft[0]).toContain('O dólar está em 5,20.');
    expect(text(3)).toContain('O dólar está em 5,20.');
  });

  it('ends with the voice, which only says what was found', async () => {
    const {run, sent} = setup(
      [
        plan('sim', 'abrir a loja', 'ler o preço'),
        'abrir Loja; fim',
        'ler',
        'Custa 24,90.',
      ],
      {task: 'quanto custa o arroz'},
      {ler_pagina: {page: 'Arroz\nR$ 24,90', screen: undefined}},
    );
    await expect(run()).resolves.toMatchObject({answer: 'Custa 24,90.'});
    expect(sent.at(-1)!.messages[1]!.content).toContain('- R$ 24,90');
  });

  const screen = 'App: Loja\n1 [botão] Ana Silva\n2 [botão] Ana Souza';
  const book = () => ({all: [], learn: jest.fn(), forget: jest.fn()});
  const unsure = [
    {
      content: 'tocar 1',
      probs: [
        {tok_str: '1', prob: 0.4},
        {tok_str: '2', prob: 0.6},
      ],
    },
  ];

  it('asks which one instead of guessing between two', async () => {
    const askPerson = jest.fn(async () => 'a Souza');
    const touched: unknown[] = [];
    const {run, doubt} = setup(
      [plan('nao', 'entrar na Ana'), 'tocar 1'],
      {
        task: 'entra na conversa da Ana',
        askPerson,
        onAction: action => touched.push(action),
      },
      {ler_tela: {screen}},
    );
    doubt({'tocar 1': unsure});
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(askPerson).toHaveBeenCalledWith('É Ana Silva ou Ana Souza?');
    expect(touched).toEqual([{acao: 'tocar', alvo: '2'}]);

    const silent = setup(
      [plan('nao', 'entrar na Ana'), 'tocar 1'],
      {task: 'entra na conversa da Ana', askPerson: async () => null},
      {ler_tela: {screen}},
    );
    silent.doubt({'tocar 1': unsure});
    const {answer} = await silent.run();
    expect(answer).toContain('fiquei em dúvida entre Ana Silva e Ana Souza');
    expect(silent.done).toEqual(['ler_tela']);
  });

  it('calls the strong model when it is not sure of the item', async () => {
    const thought = jest.fn(async () => ({text: 'tocar 2; fim', content: ''}));
    const touched: unknown[] = [];
    const {run, doubt} = setup(
      [plan('nao', 'abrir a conta'), 'tocar 1'],
      {
        task: 'abre a conta',
        strong: async () => ({
          engine: {completion: thought} as unknown as CompletionEngine,
        }),
        onAction: action => touched.push(action),
      },
      {ler_tela: {screen}},
    );
    doubt({'tocar 1': unsure});
    await run();
    expect(thought).toHaveBeenCalledTimes(1);
    expect(touched).toEqual([{acao: 'tocar', alvo: '2'}]);
  });

  it('lets the model ask, and shows it the answer', async () => {
    const {run, text} = setup(
      [plan('nao', 'escolher a cor'), 'perguntar Qual cor?', 'tocar Azul; fim'],
      {task: 'escolhe a cor', askPerson: async () => 'azul'},
    );
    await run();
    expect(text(2)).toContain(
      'A pessoa disse depois: azul (quando perguntei: Qual cor?)',
    );
  });

  it('checks the result and does what was missing, once', async () => {
    const {run, done, text} = setup(
      [
        plan('nao', 'abrir o app', 'tocar em A'),
        'abrir X; fim',
        'tocar A; fim',
        'nao',
        'tocar em B',
        'tocar B; fim',
      ],
      {task: 'abre e toca nos dois'},
    );
    await expect(run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(done).toEqual(['ler_tela', 'abrir_app', 'tocar', 'tocar']);
    expect(text(5)).toContain('3 [AGORA] tocar em B');
  });

  it('says it is not sure when the check fails and nothing is left', async () => {
    const habits = book();
    const {run} = setup(
      [
        plan('nao', 'abrir o app', 'tocar em A'),
        'abrir X; fim',
        'tocar A; fim',
        'nao',
        'Nada.',
      ],
      {task: 'abre e toca', habits},
    );
    const {answer} = await run();
    expect(answer).toContain('não tenho certeza');
    expect(habits.learn).not.toHaveBeenCalled();
  });

  it('learns a straight way, by the words of each item', async () => {
    const habits = book();
    const {run} = setup(
      [
        plan('nao', 'abrir a loja', 'entrar'),
        'abrir Loja; fim',
        'tocar 1; fim',
        'sim',
      ],
      {task: 'abre a loja e entra', habits},
      {abrir_app: {screen: 'App: Loja\n1 [botão] Entrar'}},
    );
    await run();
    expect(habits.learn).toHaveBeenCalledWith(
      expect.objectContaining({
        order: 'abre a loja e entra',
        steps: [
          {acao: 'abrir_app', app: expect.any(String)},
          {acao: 'tocar', alvo: 'Entrar'},
        ],
      }),
    );
  });

  it('does not learn a way with a stumble, or that nobody could repeat', async () => {
    const stumbled = book();
    const first = setup(
      [
        plan('nao', 'abrir a loja', 'entrar'),
        'abrir Loja; fim',
        'tocar X',
        'tocar Y; fim',
        'sim',
      ],
      {task: 'abre a loja e entra', habits: stumbled},
      {tocar: {ok: false}},
    );
    await first.run();
    expect(stumbled.learn).not.toHaveBeenCalled();

    const twins = book();
    const second = setup(
      [
        plan('nao', 'abrir a loja', 'entrar'),
        'abrir Loja; fim',
        'tocar 2; fim',
        'sim',
      ],
      {task: 'abre a loja e entra', habits: twins},
      {abrir_app: {screen: 'App: Loja\n1 [botão] Ver\n2 [botão] Ver'}},
    );
    await second.run();
    expect(twins.learn).not.toHaveBeenCalled();
  });
});
