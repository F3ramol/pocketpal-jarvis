import {_resetAppsForTests, runAndroidAction} from '../core/AndroidActions';
import {AssistantBridge} from '../native/AssistantBridge';

jest.mock('../native/AssistantBridge', () => ({
  AssistantBridge: {
    listApps: jest.fn(async () => [
      {packageName: 'com.whatsapp', label: 'WhatsApp'},
    ]),
    launchApp: jest.fn(async () => true),
    openUrl: jest.fn(async () => true),
    openUrlIn: jest.fn(async () => true),
    waitForScreen: jest.fn(async () => true),
    readScreen: jest.fn(async () => 'App: X\n1 [botão] Enviar'),
    tap: jest.fn(),
    pressEnter: jest.fn(),
  },
}));

const bridge = jest.mocked(AssistantBridge);

describe('runAndroidAction', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    _resetAppsForTests();
  });

  it('opens an app by the way it sounds', async () => {
    const report = await runAndroidAction({acao: 'abrir_app', app: 'uatizap'});
    expect(bridge.launchApp).toHaveBeenCalledWith('com.whatsapp');
    expect(report).toMatchObject({ok: true, screen: expect.any(String)});
  });

  it('opens an app even without accessibility', async () => {
    bridge.waitForScreen.mockRejectedValueOnce(new Error('off'));
    bridge.readScreen.mockRejectedValueOnce(new Error('off'));
    await expect(
      runAndroidAction({acao: 'abrir_app', app: 'WhatsApp'}),
    ).resolves.toEqual({
      ok: true,
      message: 'WhatsApp aberto.',
      screen: undefined,
    });
  });

  it('looks words up in the browser that was asked for', async () => {
    await runAndroidAction({
      acao: 'abrir_site',
      url: 'folha de sp',
      app: 'WhatsApp',
    });
    expect(bridge.openUrlIn).toHaveBeenCalledWith(
      'https://www.google.com/search?q=folha%20de%20sp',
      'com.whatsapp',
    );
    await runAndroidAction({acao: 'abrir_site', url: 'folha.uol.com.br'});
    expect(bridge.openUrl).toHaveBeenCalledWith('https://folha.uol.com.br');
  });

  it('does not wait for the screen when nobody will read it', async () => {
    await runAndroidAction(
      {acao: 'abrir_app', app: 'WhatsApp'},
      undefined,
      false,
    );
    expect(bridge.waitForScreen).not.toHaveBeenCalled();
    expect(bridge.readScreen).not.toHaveBeenCalled();
  });

  it('taps a sensitive button only after a yes', async () => {
    bridge.tap.mockImplementation(async (_, confirmed) =>
      confirmed
        ? {status: 'ok', label: 'Enviar'}
        : {status: 'sensitive', label: 'Enviar'},
    );
    const yes = jest.fn(async () => true);
    const tap = {acao: 'tocar', alvo: '1'} as const;
    expect((await runAndroidAction(tap, yes)).ok).toBe(true);
    expect(yes).toHaveBeenCalledWith('Posso tocar em Enviar?');

    bridge.tap.mockClear();
    expect((await runAndroidAction(tap, async () => false)).ok).toBe(false);
    expect((await runAndroidAction(tap)).ok).toBe(false);
    expect(bridge.tap).not.toHaveBeenCalledWith('1', true);
  });

  it('never insists on a blocked button', async () => {
    bridge.tap.mockResolvedValue({status: 'blocked', label: 'Pagar'});
    const confirm = jest.fn(async () => true);
    const report = await runAndroidAction({acao: 'tocar', alvo: '2'}, confirm);
    expect(report.ok).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('refuses addresses that are not web pages', async () => {
    const report = await runAndroidAction({
      acao: 'abrir_site',
      url: 'intent://x y',
    });
    expect(report.ok).toBe(false);
    expect(bridge.openUrl).not.toHaveBeenCalled();
  });
});
