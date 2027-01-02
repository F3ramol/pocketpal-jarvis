import type {ActionReport} from '../core/AndroidActions';
import {Notebook} from '../core/notebook';
import type {AndroidAction} from '../core/protocol';
import type {WikiTools} from '../search/wiki';
import {
  callsInText,
  ContextTooSmall,
  lockedTools,
  runLoop,
  spokenPart,
  toolsFor,
  type LoopOptions,
} from '../session/loop';

jest.mock('../core/AndroidActions', () => ({
  runAndroidAction: jest.fn(),
}));

interface Scripted {
  content?: string;
  calls?: Array<[string, Record<string, unknown>]>;
}

/** An engine that answers from a script and keeps what it was asked. */
const engineOf = (script: Scripted[]) => {
  const asked: Array<Record<string, any>> = [];
  const engine = {
    completion: jest.fn(async (params: any, onData: (d: any) => void) => {
      asked.push(JSON.parse(JSON.stringify(params)));
      const next = script.shift() ?? {content: 'Pronto.'};
      const content = next.content ?? '';
      // As llama.rn does: the new piece in `token`, all so far in `content`.
      let soFar = '';
      for (const part of content.match(/.{1,6}/gs) ?? []) {
        soFar += part;
        onData({token: part, content: soFar});
      }
      return {
        text: content,
        content,
        tool_calls: (next.calls ?? []).map(([name, args], i) => ({
          id: `id${asked.length}_${i}`,
          type: 'function',
          function: {name, arguments: JSON.stringify(args)},
        })),
      };
    }),
    stopCompletion: jest.fn(),
  };
  return {engine, asked};
};

const HOME = 'App: Início\n7 [botão] YouTube\n8 [botão] Maps';
const YOUTUBE = 'App: YouTube\n3 [campo] Buscar\n4 [botão] Inscrições';
const RESULTS =
  'App: YouTube\n3 [campo] Buscar = "gatos"\n9 [botão] Gatos fofos';

const phone = (screens: Record<string, string>, start = HOME) => {
  let screen = start;
  const done: AndroidAction[] = [];
  const act = jest.fn(async (action: AndroidAction): Promise<ActionReport> => {
    done.push(action);
    if (action.acao === 'ler_tela') {
      return {ok: true, message: '', screen};
    }
    const key =
      'alvo' in action ? `${action.acao} ${action.alvo}` : action.acao;
    screen = screens[key] ?? screen;
    return {ok: true, message: 'Feito.', screen};
  });
  return {act, done};
};

const run = (
  script: Scripted[],
  extra: Partial<LoopOptions> = {},
  screens: Record<string, string> = {},
) => {
  const {engine, asked} = engineOf(script);
  const {act, done} = phone(screens);
  const said: string[] = [];
  const turns: number[] = [];
  const outcome = runLoop({
    engine: engine as never,
    signal: new AbortController().signal,
    order: 'abre os gatos no YouTube',
    history: [],
    contextTokens: 8192,
    confirm: async () => true,
    onText: delta => said.push(delta),
    onTurnEnd: () => turns.push(said.length),
    act: act as never,
    settleMs: 0,
    searchTools: {
      search: jest.fn(async () => [
        {
          title: 'Clima',
          url: 'https://x.example',
          text: 'Amanhã faz sol em Campinas.',
        },
      ]),
      read: jest.fn(async (source: any) => source),
    },
    ...extra,
  });
  return {outcome, asked, said, turns, done, act};
};

describe('runLoop', () => {
  it('answers a plain question at once, without the screen', async () => {
    const {outcome, said, done, asked} = run([{content: 'Oi! Tudo bem.'}]);
    expect(await outcome).toMatchObject({
      answer: 'Oi! Tudo bem.',
      acted: false,
    });
    expect(said.join('')).toBe('Oi! Tudo bem.');
    expect(done).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  it("thinks with the chat's settings and offers its tools", async () => {
    const {outcome, asked} = run([{content: 'Certo.'}], {
      settings: {temperature: 0.7, enable_thinking: true, n_predict: 512},
      stop: ['</s>'],
    });
    await outcome;
    const [params] = asked;
    expect(params).toMatchObject({
      temperature: 0.7,
      jinja: true,
      tool_choice: 'auto',
      enable_thinking: true,
      chat_template_kwargs: {enable_thinking: true},
      stop: ['</s>'],
    });
    expect(params!.n_predict).toBeGreaterThanOrEqual(1024);
    const names = params!.tools.map((t: any) => t.function.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'read_screen',
        'tap',
        'web_search',
        'ask_person',
      ]),
    );
    expect(params!.messages[0].role).toBe('system');
    expect(params!.messages.at(-1).content).toContain(
      'abre os gatos no YouTube',
    );
  });

  it('does what it wants in any order, and talks in between', async () => {
    const {outcome, asked, said, done} = run(
      [
        {content: 'Já vou.', calls: [['read_screen', {}]]},
        {calls: [['tap', {item: 1}]]},
        {
          calls: [
            ['type_text', {item: 1, text: 'gatos'}],
            ['press_enter', {}],
          ],
        },
        {content: 'Achei.', calls: [['tap', {item: 3}]]},
        {content: 'Está passando gatos fofos.'},
      ],
      {},
      {
        'tocar 7': YOUTUBE,
        'digitar 3': RESULTS,
        enter: RESULTS,
      },
    );
    const result = await outcome;
    expect(result.acted).toBe(true);
    expect(result.answer).toBe('Está passando gatos fofos.');
    expect(said.join('')).toBe('Já vou.Achei.Está passando gatos fofos.');
    expect(done.filter(({acao}) => acao !== 'ler_tela')).toEqual([
      {acao: 'tocar', alvo: '7'},
      {acao: 'digitar', texto: 'gatos', alvo: '3'},
      {acao: 'enter'},
      {acao: 'tocar', alvo: '9'},
    ]);
    // Every call gets its own answer, after the turn that asked for it.
    const last = asked.at(-1)!.messages;
    const tools = last.filter((m: any) => m.role === 'tool');
    expect(tools).toHaveLength(5);
    expect(tools[0].content).toContain('1 YouTube');
    expect(tools[1].content).toContain('Buscar');
    const assistant = last.filter((m: any) => m.role === 'assistant');
    expect(assistant[0].tool_calls[0].function.name).toBe('read_screen');
    expect(tools[0].tool_call_id).toBe(assistant[0].tool_calls[0].id);
  });

  it('searches and reads what it found before answering', async () => {
    const {outcome, asked} = run([
      {calls: [['web_search', {query: 'clima amanhã Campinas'}]]},
      {content: 'Amanhã faz sol.'},
    ]);
    expect((await outcome).answer).toBe('Amanhã faz sol.');
    const reply = asked[1]!.messages.at(-1);
    expect(reply.role).toBe('tool');
    expect(reply.content).toContain('Amanhã faz sol em Campinas.');
  });

  it('asks the person and hands the answer back', async () => {
    const askPerson = jest.fn(async () => 'a Ana Paula');
    const {outcome, asked} = run(
      [{calls: [['ask_person', {question: 'Qual Ana?'}]]}, {content: 'Certo.'}],
      {askPerson},
    );
    await outcome;
    expect(askPerson).toHaveBeenCalledWith('Qual Ana?');
    expect(asked[1]!.messages.at(-1).content).toContain('a Ana Paula');
  });

  it('is told to skip a part it keeps failing at, and goes on', async () => {
    const stuck: Scripted[] = [{calls: [['read_screen', {}]]}];
    for (let i = 0; i < 8; i++) {
      stuck.push({calls: [['tap', {item: 2}]]});
    }
    stuck.push({content: 'Não consegui abrir o Maps.'});
    const {outcome, asked} = run(stuck);
    const result = await outcome;
    expect(result.answer).toBe('Não consegui abrir o Maps.');
    const warnings = asked
      .flatMap(a => a.messages)
      .filter(
        (m: any) => m.role === 'tool' && /Pule esta parte/.test(m.content),
      );
    expect(warnings.length).toBeGreaterThan(0);
    // No limit of steps: it only ends when the model answers.
    expect(asked).toHaveLength(10);
  });

  it('understands a call written as text, and does not say it', async () => {
    const {outcome, said, done} = run([
      {content: 'Vou olhar.\n{"name": "read_screen", "arguments": {}}'},
      {content: 'Estou na tela inicial.'},
    ]);
    await outcome;
    expect(done[0]).toEqual({acao: 'ler_tela'});
    expect(said.join('')).toBe('Vou olhar.Estou na tela inicial.');
  });

  it('keeps a straight way as a hint for the next time', async () => {
    const stored: any[] = [];
    const habits = {
      get all() {
        return stored;
      },
      learn: (habit: any) => stored.push(habit),
      forget: jest.fn(),
    };
    const first = run(
      [
        {calls: [['open_app', {app: 'YouTube'}]]},
        {calls: [['tap', {item: 2}]]},
        {content: 'Pronto.'},
      ],
      {habits},
      {abrir_app: YOUTUBE, 'tocar 4': 'App: YouTube\n5 [texto] Nada novo'},
    );
    await first.outcome;
    expect(stored).toHaveLength(1);
    expect(stored[0].steps).toEqual([
      {acao: 'abrir_app', app: 'YouTube'},
      {acao: 'tocar', alvo: 'Inscrições'},
    ]);
    stored[0].at = 0;
    const second = run([{content: 'Certo.'}], {habits});
    await second.outcome;
    expect(second.asked[0]!.messages.at(-1).content).toContain(
      'tocar em "Inscrições"',
    );
  });

  it('keeps to the window, remembering what it did', async () => {
    const many: Scripted[] = [{calls: [['read_screen', {}]]}];
    for (let i = 0; i < 30; i++) {
      many.push({
        content: `Passo ${i} ${'x'.repeat(200)}`,
        calls: [['scroll', {direction: i % 2 ? 'up' : 'down'}]],
      });
    }
    many.push({content: 'Fim.'});
    const {outcome, asked} = run(many, {contextTokens: 2400});
    await outcome;
    const last = asked.at(-1)!.messages;
    const size = JSON.stringify(last).length;
    expect(size).toBeLessThan(2400 * 2.8 + 2000);
    expect(
      last.find((m: any) => m.role === 'user' && /já fez/.test(m.content)),
    ).toBeTruthy();
  });

  it('keeps notes and facts where it asked', async () => {
    const notes = new Notebook(
      () => '',
      () => {},
    );
    const {outcome} = run(
      [
        {calls: [['write_note', {note: 'preço 12 reais'}]]},
        {calls: [['calculate', {expression: '12*3'}]]},
        {content: 'Dá 36 reais.'},
      ],
      {notes},
    );
    await outcome;
    expect(notes.draft).toEqual(['preço 12 reais']);
  });
});

describe('small windows', () => {
  it('fits the default window of 2048, answer included', async () => {
    const {outcome, asked} = run([{content: 'A vaca.'}], {
      contextTokens: 2048,
      settings: {enable_thinking: true, n_predict: 1024},
    });
    expect((await outcome).answer).toBe('A vaca.');
    const {messages, tools, n_predict} = asked[0]!;
    const chars =
      JSON.stringify(messages).length + JSON.stringify(tools).length;
    expect(chars / 2.8 + n_predict).toBeLessThan(2048);
    expect(n_predict).toBeGreaterThanOrEqual(160);
  });

  it('says what to change when nothing fits', async () => {
    const {outcome} = run([{content: 'Oi.'}], {contextTokens: 1024});
    await expect(outcome).rejects.toThrow(ContextTooSmall);
    await expect(outcome).rejects.toThrow('8192');
  });
});

describe('locked phone', () => {
  const toolNames = (params: any) =>
    params.tools.map((t: any) => t.function.name);
  const notes = new Notebook(
    () => 'o cofre é 1234',
    () => {},
  );

  it('only answers and searches, and tells nothing personal', async () => {
    const {outcome, asked, act} = run(
      [{calls: [['open_app', {app: 'YouTube'}]]}, {content: 'Desbloqueie.'}],
      {
        isLocked: async () => true,
        notes,
        history: [{user: 'segredo', answer: 'guardado'}],
      },
    );
    expect(await outcome).toMatchObject({acted: false, locked: true});
    expect(toolNames(asked[0])).toEqual([
      'web_search',
      'ask_person',
      'calculate',
    ]);
    expect(act).not.toHaveBeenCalled();
    expect(asked[1]!.messages.at(-1).content).toContain('bloqueado');
    expect(JSON.stringify(asked)).not.toMatch(/1234|segredo/);
  });

  it('is free again as soon as the phone is unlocked', async () => {
    let locked = true;
    const {outcome, asked, done} = run(
      [{calls: [['calculate', {expression: '1+1'}]]}, {calls: [['home', {}]]}],
      {
        isLocked: async () => locked,
        askPerson: undefined,
        onStep: () => {
          locked = false;
        },
      },
    );
    expect((await outcome).locked).toBeUndefined();
    expect(toolNames(asked[1])).toContain('tap');
    expect(asked[1]!.messages[0].content).not.toContain('bloqueado');
    expect(done).toContainEqual({acao: 'inicio'});
  });

  it('does not copy an old refusal once unlocked', async () => {
    const {outcome, asked} = run([{content: 'Certo.'}], {
      history: [
        {
          user: 'abre o Maps',
          answer: 'O celular está bloqueado.',
          locked: true,
        },
      ],
    });
    await outcome;
    const sent = JSON.stringify(asked[0]!.messages);
    expect(sent).toContain('abre o Maps');
    expect(sent).not.toContain('está bloqueado');
    // Having locked the screen on request is not a refusal.
    const other = run([{content: 'Certo.'}], {
      history: [{user: 'bloqueia a tela', answer: 'Tela bloqueada.'}],
    });
    await other.outcome;
    expect(JSON.stringify(other.asked[0]!.messages)).toContain(
      'Tela bloqueada.',
    );
  });

  it('stops touching when the phone is locked halfway', async () => {
    let locked = false;
    const {outcome, done} = run(
      [
        {
          calls: [
            ['home', {}],
            ['back', {}],
          ],
        },
        {content: 'Parei.'},
      ],
      {
        isLocked: async () => locked,
        onTool: () => {
          locked = done.length > 0;
        },
      },
    );
    await outcome;
    expect(done).not.toContainEqual({acao: 'voltar'});
  });
});

describe('text around calls', () => {
  it('finds calls a model wrote as text', () => {
    expect(
      callsInText('ok {"name": "tap", "arguments": {"item": 3}}', ['tap']),
    ).toEqual([{id: '', name: 'tap', args: {item: 3}}]);
    expect(callsInText('{"name": "nada", "arguments": {}}', ['tap'])).toEqual(
      [],
    );
  });

  it('speaks only what comes before a call', () => {
    expect(spokenPart('Abrindo.\n<tool_call>{"name":"x"}</tool_call>')).toBe(
      'Abrindo.',
    );
    expect(spokenPart('<think>hmm</think>Oi.')).toBe('Oi.');
  });
});

describe('what is spoken', () => {
  const names = toolsFor(true, true, true).map(t => t.function.name);

  it('never says a call written as code, in any format', () => {
    for (const written of [
      'Vou calcular. ```python\ncalculate("2+2")\n```',
      'Vou calcular. calculate(expression="2+2")',
      'Vou calcular. [calculate(expression="2+2")]',
      'Vou calcular. {"tool": "calculate", "args": {"expression": "2+2"}}',
      'Vou calcular. <function=calculate>{"expression": "2+2"}</function>',
      'Vou calcular. <|python_tag|>calculate.call(expression="2+2")',
    ]) {
      expect(spokenPart(written)).toBe('Vou calcular.');
    }
  });

  it('reads calls written as text in the usual formats', () => {
    expect(callsInText('calculate(expression="12*3")', names)[0]).toMatchObject(
      {name: 'calculate', args: {expression: '12*3'}},
    );
    expect(callsInText('calculate("2+2")', names)[0]).toMatchObject({
      name: 'calculate',
      args: {expression: '2+2'},
    });
    expect(
      callsInText(
        '{"function": {"name": "web_search", "arguments": {"query": "tempo"}}}',
        names,
      )[0],
    ).toMatchObject({name: 'web_search', args: {query: 'tempo'}});
    expect(
      callsInText(
        '<function=wiki_search>{"query": "Brasil"}</function>',
        names,
      )[0],
    ).toMatchObject({name: 'wiki_search', args: {query: 'Brasil'}});
    expect(callsInText('Eu calculei de cabeça.', names)).toEqual([]);
  });

  it('leaves out tool names and the numbers of the screen', () => {
    expect(spokenPart('Usei o web_search e achei.')).toBe('Usei o e achei.');
    expect(spokenPart('Toquei no item 7, o YouTube.')).toBe(
      'Toquei no, o YouTube.',
    );
    expect(spokenPart('Abri [8] Maps.')).toBe('Abri Maps.');
  });

  it('does a call written as text and does not say it', async () => {
    const {outcome, said} = run([
      {content: 'Vou ver. calculate(expression="6*7")'},
      {content: 'Dá 42.'},
    ]);
    expect(await outcome).toMatchObject({answer: 'Dá 42.'});
    expect(said.join('')).not.toMatch(/calculate|\(|\{/);
  });
});

describe('the Wikipedia on the phone', () => {
  const wiki = (): WikiTools => ({
    search: jest.fn(async () => [
      {title: 'Brasil', path: 'A/Brasil', snippet: ''},
    ]),
    suggest: jest.fn(async () => []),
    read: jest.fn(async () => ({
      title: 'Brasil',
      text: 'O Brasil é o maior país da América do Sul.\nA capital é Brasília.',
    })),
  });

  it('is offered only when chosen, also on the lock screen', () => {
    const names = (tools: ReturnType<typeof toolsFor>) =>
      tools.map(t => t.function.name);
    expect(names(toolsFor(true, false))).not.toContain('wiki_search');
    expect(names(toolsFor(true, false, true))).toContain('wiki_search');
    expect(names(lockedTools(false, true))).toEqual(
      expect.arrayContaining(['wiki_search', 'wiki_read']),
    );
  });

  it('looks things up and tells the model the lines that answer', async () => {
    const tools = wiki();
    const {outcome, asked} = run(
      [
        {calls: [['wiki_search', {query: 'capital do Brasil'}]]},
        {content: 'É Brasília.'},
      ],
      {wiki: tools},
    );
    expect(await outcome).toMatchObject({answer: 'É Brasília.'});
    expect(tools.search).toHaveBeenCalled();
    const reply = asked[1]!.messages.find((m: any) => m.role === 'tool');
    expect(reply.content).toContain('A capital é Brasília.');
    expect(asked[0]!.messages[0].content).toMatch(/Wikipédia do celular/);
  });

  it('shows what it thought and did, for the person to read', async () => {
    const shown: string[] = [];
    const {outcome} = run(
      [
        {
          content: '<think>Vou procurar.</think>',
          calls: [['wiki_search', {query: 'Brasil'}]],
        },
        {content: 'É Brasília.'},
      ],
      {wiki: wiki(), onReasoning: text => shown.push(text)},
    );
    await outcome;
    const last = shown.at(-1)!;
    expect(last).toContain('Pensou: Vou procurar.');
    expect(last).toContain('→ Na Wikipédia: Brasil');
    expect(last).toContain('← ');
    expect(last).toContain('Respondeu: É Brasília.');
  });
});
