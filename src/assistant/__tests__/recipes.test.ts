import {_resetAppsForTests} from '../core/AndroidActions';
import {AssistantBridge} from '../native/AssistantBridge';
import builtIn from '../recipes/receitas.json';
import {
  matchRecipe,
  parseRecipeBook,
  recipeAction,
  recipeNamed,
} from '../recipes/recipes';
import {runRecipe} from '../recipes/runRecipe';
import {splitTasks} from '../recipes/tasks';

jest.mock('../native/AssistantBridge', () => ({
  AssistantBridge: {
    listApps: jest.fn(async () => [
      {packageName: 'com.whatsapp', label: 'WhatsApp'},
    ]),
    openUrlIn: jest.fn(async () => true),
    waitForScreen: jest.fn(async () => true),
    readScreen: jest.fn(),
    tap: jest.fn(async () => ({status: 'ok'})),
  },
}));

const bridge = jest.mocked(AssistantBridge);
const signal = new AbortController().signal;
const filled =
  'App: WhatsApp\n1 [campo] Mensagem = "chego às 8"\n2 [botão] Enviar';
const empty = 'App: WhatsApp\n1 [campo] Mensagem\n2 [botão] Voz';

describe('sentences that need no model', () => {
  it.each([
    ['me leva até o aeroporto de Guarulhos', 'rota', {lugar: 'aeroporto de Guarulhos'}],
    ['como chego na Avenida Paulista', 'rota', {lugar: 'Avenida Paulista'}],
    ['toca Legião Urbana no Spotify', 'tocar_musica', {busca: 'Legião Urbana'}],
    ['toca Anitta no YouTube', 'video_youtube', {busca: 'Anitta'}],
    ['instala o Duolingo', 'baixar_app', {busca: 'Duolingo'}],
  ])('%s', (text, name, values) => {
    const call = matchRecipe(text);
    expect(call?.recipe.nome).toBe(name);
    expect(call?.values).toEqual(values);
  }); // prettier-ignore

  it.each([
    'manda mensagem pra Ana no WhatsApp',
    'liga pra Ana',
    'acessar o Firefox',
    'liga a televisão',
    'toca no botão azul',
    'quanto custa mandar mensagem para fora',
  ])('leaves "%s" to the model', text => {
    expect(matchRecipe(text)).toBeNull();
  });
});

describe('splitTasks', () => {
  const understood = (part: string) =>
    /^(liga a lanterna|abre o YouTube|manda oi pra Ana|abre o Maps|toca Anitta)$/.test(
      part,
    );

  it('makes a list only when it is one', () => {
    expect(
      splitTasks(
        'manda oi pra Ana, depois abre o Maps e depois toca Anitta',
        understood,
      ),
    ).toEqual(['manda oi pra Ana', 'abre o Maps', 'toca Anitta']);
    expect(splitTasks('liga a lanterna e abre o YouTube', understood)).toEqual([
      'liga a lanterna',
      'abre o YouTube',
    ]);
    const message = 'manda mensagem pra Ana dizendo que depois eu passo aí';
    expect(splitTasks(message, understood)).toEqual([message]);
    // One piece that needs thinking sends the whole order to the model.
    const mixed = 'abre o Maps e me diz se tem trânsito';
    expect(splitTasks(mixed, understood)).toEqual([mixed]);
    const names = 'quem são João e Maria';
    expect(splitTasks(names, understood)).toEqual([names]);
  });
});

// A task that sends something may still come in a new recipe file.
const {receitas} = parseRecipeBook({
  versao: 9,
  receitas: [
    {
      nome: 'recado',
      descricao: 'manda um recado',
      campos: {
        lugar: {pergunta: 'Para onde?'},
        texto: {pergunta: 'O que eu escrevo?'},
      },
      frases: ['recado em {lugar}: {texto}'],
      passos: [
        {perguntar: 'Mando "{texto}" para {lugar}?'},
        {abrir: 'https://x.example/{texto}', pacotes: ['com.whatsapp']},
        {campo_com: '{texto}'},
        {enviar: 'Enviar'},
        {campo_sem: '{texto}'},
      ],
      feito: 'Enviei.',
    },
  ],
});

describe('runRecipe', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    _resetAppsForTests();
  });
  const note = (values: Record<string, string>) => ({
    recipe: receitas[0]!,
    values,
  });

  it('says what was filled, and "?" for what was not', () => {
    expect(recipeAction(note({texto: 'oi'}))).toBe('recado ? | oi');
    expect(recipeAction(note({}))).toBe('recado');
    expect(recipeNamed('conversar')).toBeUndefined();
  });

  it('asks, sends and checks', async () => {
    bridge.readScreen.mockResolvedValueOnce(filled).mockResolvedValue(empty);
    const confirm = jest.fn(async () => true);
    await expect(
      runRecipe(note({lugar: 'grupo', texto: 'chego às 8'}), confirm, signal),
    ).resolves.toEqual({kind: 'done', text: 'Enviei.'});
    expect(confirm).toHaveBeenCalledWith('Mando "chego às 8" para grupo?');
    expect(bridge.openUrlIn).toHaveBeenCalledWith(
      'https://x.example/chego%20%C3%A0s%208',
      'com.whatsapp',
    );
    expect(bridge.tap).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a yes', async () => {
    const outcome = await runRecipe(
      note({lugar: 'grupo', texto: 'oi'}),
      async () => false,
      signal,
    );
    expect(outcome.kind).toBe('stopped');
    expect(bridge.openUrlIn).not.toHaveBeenCalled();
    expect(bridge.tap).not.toHaveBeenCalled();
  });

  it('asks for what is missing', async () => {
    await expect(
      runRecipe(note({lugar: 'grupo'}), async () => true, signal),
    ).resolves.toEqual({
      kind: 'ask',
      field: 'texto',
      text: 'O que eu escrevo?',
    });
  });
});

describe('recipe file', () => {
  it('refuses to send without asking', () => {
    const file = {
      versao: 9,
      receitas: [
        {
          nome: 'recado',
          descricao: 'manda',
          campos: {texto: {pergunta: 'O quê?'}},
          frases: ['recado {texto}'],
          passos: [{enviar: 'Enviar'}],
          feito: '',
        },
      ],
    };
    expect(() => parseRecipeBook(file)).toThrow('perguntar antes');
  });

  it('knows nothing of people: no calls, no messages, no contacts', () => {
    expect(JSON.stringify(builtIn)).not.toMatch(/contato|ligar|mensagem/i);
  });
});
