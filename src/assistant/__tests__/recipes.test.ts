import {_resetAppsForTests} from '../core/AndroidActions';
import {AssistantBridge} from '../native/AssistantBridge';
import {_resetContactsForTests, internationalNumber} from '../recipes/contacts';
import builtIn from '../recipes/receitas.json';
import {
  matchRecipe,
  parseRecipeBook,
  parseRecipeCall,
} from '../recipes/recipes';
import {runRecipe} from '../recipes/runRecipe';
import {splitTasks} from '../recipes/tasks';

jest.mock('../native/AssistantBridge', () => ({
  AssistantBridge: {
    listApps: jest.fn(async () => [
      {packageName: 'com.whatsapp', label: 'WhatsApp'},
    ]),
    listContacts: jest.fn(async () => [
      {name: 'Ana Paula', number: '+5511988887777'},
      {name: 'João Silva', number: '11 97777-6666'},
      {name: 'João Souza', number: '+5511966665555'},
      {name: 'Vizinho', number: '3333-4444'},
    ]),
    openUrlIn: jest.fn(async () => true),
    waitForScreen: jest.fn(async () => true),
    readScreen: jest.fn(),
    tap: jest.fn(async () => ({status: 'ok'})),
    call: jest.fn(async () => true),
  },
}));

const bridge = jest.mocked(AssistantBridge);
const signal = new AbortController().signal;
const filled =
  'App: WhatsApp\n1 [campo] Mensagem = "chego às 8"\n2 [botão] Enviar';
const empty = 'App: WhatsApp\n1 [campo] Mensagem\n2 [botão] Voz';

describe('sentences that need no model', () => {
  it.each([
    ['manda mensagem pra Ana no WhatsApp dizendo que chego às 8', 'mensagem_whatsapp', {quem: 'Ana', texto: 'chego às 8'}],
    ['Manda uma mensagem no zap para minha mãe, dizendo: boa noite', 'mensagem_whatsapp', {quem: 'minha mãe', texto: 'boa noite'}],
    ['manda vou para casa agora para o João no WhatsApp', 'mensagem_whatsapp', {quem: 'o João', texto: 'vou para casa agora'}],
    ['avisa a Ana no zap que atrasei', 'mensagem_whatsapp', {quem: 'Ana', texto: 'atrasei'}],
    ['manda mensagem pra Ana', 'mensagem_whatsapp', {quem: 'Ana'}],
    ['liga pro João Silva', 'ligar', {quem: 'João Silva'}],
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
    'manda mensagem pra Ana no Telegram',
    'manda uma foto pra Ana no WhatsApp',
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

describe('runRecipe', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    _resetAppsForTests();
    _resetContactsForTests();
  });
  const message = (values: Record<string, string>) => ({
    ...parseRecipeCall('{"acao":"mensagem_whatsapp"}')!,
    values,
  });

  it('asks with the full name, sends and checks', async () => {
    bridge.readScreen.mockResolvedValueOnce(filled).mockResolvedValue(empty);
    const confirm = jest.fn(async () => true);
    await expect(
      runRecipe(message({quem: 'ana', texto: 'chego às 8'}), confirm, signal),
    ).resolves.toEqual({kind: 'done', text: 'Enviei para Ana Paula.'});
    expect(confirm).toHaveBeenCalledWith(
      'Posso mandar "chego às 8" para Ana Paula?',
    );
    expect(bridge.openUrlIn).toHaveBeenCalledWith(
      'https://api.whatsapp.com/send?phone=5511988887777&text=chego%20%C3%A0s%208',
      'com.whatsapp',
    );
    expect(bridge.tap).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a yes', async () => {
    const outcome = await runRecipe(
      message({quem: 'Ana', texto: 'oi'}),
      async () => false,
      signal,
    );
    expect(outcome.kind).toBe('stopped');
    expect(bridge.openUrlIn).not.toHaveBeenCalled();
    expect(bridge.tap).not.toHaveBeenCalled();
  });

  it('asks which one, who, and what', async () => {
    const yes = async () => true;
    await expect(
      runRecipe(message({quem: 'João', texto: 'oi'}), yes, signal),
    ).resolves.toMatchObject({
      kind: 'ask',
      field: 'quem',
      text: expect.stringContaining('João Silva, ou João Souza'),
    });
    await expect(
      runRecipe(message({quem: 'Ana'}), yes, signal),
    ).resolves.toMatchObject({kind: 'ask', field: 'texto'});
    await expect(
      runRecipe(message({quem: 'Zuleica', texto: 'oi'}), yes, signal),
    ).resolves.toMatchObject({kind: 'ask', field: 'quem'});
    await expect(
      runRecipe(message({quem: 'Vizinho', texto: 'oi'}), yes, signal),
    ).resolves.toMatchObject({kind: 'stopped'});
  });
});

describe('recipe file', () => {
  it('refuses to send or call without asking', () => {
    const raw = JSON.parse(JSON.stringify(builtIn)) as typeof builtIn;
    raw.receitas[0]!.passos.shift();
    expect(() => parseRecipeBook(raw)).toThrow('perguntar antes');
  });

  it('completes Brazilian numbers', () => {
    expect(internationalNumber('(011) 98888-7777')).toBe('5511988887777');
    expect(internationalNumber('+1 415 555 0100')).toBe('14155550100');
    expect(internationalNumber('98888-7777')).toBeNull();
  });
});
