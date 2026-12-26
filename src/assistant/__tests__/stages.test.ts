import type {CompletionEngine} from '../../utils/completionTypes';
import type {ActionReport} from '../core/AndroidActions';
import {pausedJob, type Job} from '../core/job';
import {Notebook} from '../core/notebook';
import type {AgentOptions} from '../session/agent';
import {runStages} from '../session/stages';

type Sent = {
  messages: Array<{role: string; content: string}>;
  response_format: object;
};

const plan = (responder: 'sim' | 'nao', ...etapas: string[]) =>
  JSON.stringify({
    acao: 'planejar',
    entendi: 'o que a pessoa quer',
    responder_no_fim: responder,
    etapas,
  });
const step = (action: object, terminou = 'sim') =>
  JSON.stringify({vejo: 'algo', encaixa: 'sim', ...action, terminou});
const say = (texto: string) => JSON.stringify({acao: 'responder', texto});

const setup = (
  replies: string[],
  options: Partial<AgentOptions> = {},
  reports: Record<string, Partial<ActionReport>> = {},
) => {
  const sent: Sent[] = [];
  const engine = {
    completion: jest.fn(async (params: Sent) => {
      sent.push(params);
      const reply = replies[Math.min(sent.length, replies.length) - 1]!;
      return {content: reply, text: reply};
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
      null,
      resume,
    );
  const text = (i: number) => sent[i]!.messages.at(-1)!.content;
  const format = (i: number) => JSON.stringify(sent[i]!.response_format);
  return {run, sent, text, format, done, spoken, notes};
};

describe('runStages', () => {
  it('plans, goes stage by stage and answers from the page', async () => {
    const {run, text, format, done, spoken} = setup(
      [
        plan('sim', 'abrir o jornal', 'ler as notícias', 'dizer as notícias'),
        step({acao: 'abrir_site', url: 'jornal'}),
        step({acao: 'ler_pagina'}),
        JSON.stringify({
          vejo: 'a',
          encaixa: 'sim',
          acao: 'responder',
          texto: 'Choveu.',
        }),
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
    expect(text(3)).toContain('Ou seja: o que a pessoa quer');
    // It cannot give an answer before the last stage.
    expect(format(1)).not.toContain('responder');
    expect(format(3)).toContain('responder');
    expect(spoken.join('')).toBe('Choveu.');
  });

  it('rewrites only the stages ahead when something unexpected shows', async () => {
    const {run, text} = setup(
      [
        plan('nao', 'abrir o app', 'tocar em Entrar'),
        step({acao: 'abrir_app', app: 'X'}),
        JSON.stringify({
          encaixa: 'nao',
          etapas: ['fechar o aviso', 'tocar em Entrar'],
        }),
        step({acao: 'tocar', alvo: 'Fechar'}),
        step({acao: 'tocar', alvo: 'Entrar'}),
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
        step({acao: 'tocar', alvo: 'A'}),
        step({acao: 'tocar', alvo: 'A'}),
        JSON.stringify({encaixa: 'nao', etapas: ['voltar']}),
        step({acao: 'voltar'}),
      ],
      {task: 'toca em A'},
      {tocar: same},
    );
    await expect(stuck.run()).resolves.toMatchObject({answer: 'Pronto.'});
    expect(stuck.format(3)).not.toContain('"tocar"');
    expect(stuck.text(3)).toContain('nada mudou');

    const endless = setup(
      [plan('nao', 'rolar'), step({acao: 'rolar', direcao: 'baixo'}, 'nao')],
      {task: 'rola a tela toda'},
    );
    await endless.run();
    expect(endless.text(4)).toContain('não está terminando');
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
        step({acao: 'ler_pagina'}),
        '{"acao":"anotar","texto":"Loja A: 50"}',
        step({acao: 'abrir_app', app: 'B'}),
        step({acao: 'ler_pagina'}),
        JSON.stringify({
          vejo: 'a',
          encaixa: 'sim',
          acao: 'responder',
          texto: 'A.',
        }),
      ],
      {},
      {ler_pagina: {page: 'Preços', screen: undefined}},
    );
    await run();
    expect(notes.draft).toContain('Loja A: 50 (ler o preço)');
    expect(text(5)).toContain('- Loja A: 50 (ler o preço)');
  });

  it('offers only what is really on the screen to be tapped', async () => {
    const screen =
      'App: X\n1 [botão] Entrar\n2 [campo] Nome\n3 [campo secreto] Senha\n4 [texto] Oi';
    const {run, sent} = setup(
      [plan('nao', 'entrar'), step({acao: 'tocar', alvo: '1'})],
      {},
      {ler_tela: {screen}},
    );
    await run();
    const {schema} = (
      sent[1]!.response_format as {json_schema: {schema: {oneOf: object[]}}}
    ).json_schema;
    expect(schema.oneOf[0]).toMatchObject({
      properties: {alvo: {enum: ['1', '2', '4']}},
    });
    expect(schema.oneOf[1]).toMatchObject({properties: {alvo: {enum: ['2']}}});
  });

  it('does not believe a step is done when the screen stayed the same', async () => {
    const same = {screen: 'App: X\n1 [botão] Entrar'};
    const {run, text} = setup(
      [
        plan('nao', 'entrar', 'sair'),
        step({acao: 'tocar', alvo: '1'}),
        JSON.stringify({vejo: 'a', encaixa: 'sim', acao: 'etapa_feita'}),
      ],
      {},
      {ler_tela: same, tocar: same},
    );
    await run();
    expect(text(2)).toContain('A tela não mudou.');
    expect(text(2)).toContain('1 [AGORA] entrar');
  });

  it('stops at a spoken no', async () => {
    const {run} = setup(
      [plan('nao', 'enviar', 'fechar'), step({acao: 'tocar', alvo: 'Enviar'})],
      {task: 'envia a mensagem'},
      {tocar: {ok: false, refused: true}},
    );
    await expect(run()).resolves.toMatchObject({
      answer: 'Tudo bem, deixei como estava.',
    });
  });

  it('always ends, saying where it stopped', async () => {
    const {run, sent} = setup(['lixo {', say('Parei no meio.')]);
    await expect(run()).resolves.toMatchObject({
      answer: expect.stringContaining('Parei no meio.'),
    });
    expect(sent.length).toBeLessThan(45);
  });

  it('keeps the window small however long it takes', async () => {
    const {run, sent} = setup(
      [
        plan('nao', ...Array.from({length: 8}, (_, i) => `etapa ${i}`)),
        step({acao: 'tocar', alvo: 'x'}),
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
        step({acao: 'abrir_app', app: 'X'}),
        JSON.stringify({
          vejo: 'aviso',
          encaixa: 'nao',
          etapas: ['fechar o aviso'],
          resto: 'manter',
        }),
        step({acao: 'tocar', alvo: 'Fechar'}),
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
      [
        plan('nao', 'entrar', 'sair'),
        step({acao: 'tocar', alvo: '1'}, 'nao'),
        step({acao: 'voltar'}),
      ],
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
        step({acao: 'tocar', alvo: '1'}),
        step({acao: 'tocar', alvo: '1'}),
        JSON.stringify({
          vejo: 'a',
          encaixa: 'nao',
          etapas: ['tentar outro botão'],
          resto: 'manter',
        }),
        step({acao: 'voltar'}),
      ],
      {task: 'entra'},
      {ler_tela: same, tocar: same},
    );
    await run();
    expect(format(2)).toContain('"alvo":{"enum":["1","2"]}');
    expect(format(4)).toContain('"alvo":{"enum":["2"]}');
    expect(text(4)).toContain('Não adianta tocar aqui em: Entrar.');
    // The stage that did not end gave its place to the new one.
    expect(text(4)).toContain('1 [AGORA] tentar outro botão');
  });

  it('plans again when a name or a number was left out', async () => {
    const {run, sent, text, notes} = setup(
      [
        plan('nao', 'abrir o banco'),
        plan('nao', 'abrir o Maps', 'avisar a Ana'),
        step({acao: 'abrir_app', app: 'Maps'}),
      ],
      {task: 'abre o Maps às 15 e avisa a Ana'},
    );
    await run();
    expect(text(1)).toContain('Seu plano esqueceu: Maps, Ana, 15');
    expect(text(2)).toContain('[AGORA] abrir o Maps');
    expect(notes.draft).toContain('Não esquecer: 15');
    expect(sent).toHaveLength(4);
  });

  it('goes on from where it was stopped, with what the person added', async () => {
    const controller = new AbortController();
    const first = setup(
      [
        plan('nao', 'abrir o app', 'tocar em Enviar'),
        step({acao: 'abrir_app', app: 'X'}),
        step({acao: 'tocar', alvo: 'A'}),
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

    const second = setup([step({acao: 'tocar', alvo: 'B'})], {
      task: 'não, o outro botão',
    });
    await expect(second.run(job)).resolves.toMatchObject({answer: 'Pronto.'});
    // No new plan: the first turn is already the stage where it stopped.
    expect(second.sent).toHaveLength(1);
    expect(second.text(0)).toContain('Pedido: abre e envia');
    expect(second.text(0)).toContain(
      'A pessoa disse depois: não, o outro botão',
    );
    expect(second.text(0)).toContain('1 [feita] abrir o app');
    expect(second.text(0)).toContain('2 [AGORA] tocar em Enviar');
    expect(second.notes.job).toBeNull();
  });
});
