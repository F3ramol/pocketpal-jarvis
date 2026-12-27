import {modelStore} from '../../store';
import {runAndroidAction} from '../core/AndroidActions';
import {AssistantBridge} from '../native/AssistantBridge';
import {runRecipe} from '../recipes/runRecipe';
import {jarvisRuntime} from '../runtime';
import {runJarvisAgent} from '../session/agent';
import {loadExchanges, saveExchange} from '../session/chat';
import {JarvisSession} from '../session/JarvisSession';
import {listen} from '../session/microphone';
import {transcribe} from '../session/recognizer';
import {openSpeaker} from '../session/voice';
import {jarvisSettings} from '../settings/jarvisSettings';

jest.mock('../../utils/asrMicPermission', () => ({
  isMicGranted: jest.fn(async () => true),
}));
jest.mock('../native/AssistantBridge', () => ({
  AssistantBridge: {
    setIsland: jest.fn(),
    setLevel: jest.fn(),
    prepareMicrophone: jest.fn(async () => true),
    openPocketPal: jest.fn(async () => true),
    onBubbleTap: jest.fn(() => ({remove: jest.fn()})),
    onIslandButton: jest.fn(() => ({remove: jest.fn()})),
  },
}));
jest.mock('../core/AndroidActions', () => ({
  getApps: jest.fn(async () => [
    {packageName: 'com.youtube', label: 'YouTube'},
  ]),
  runAndroidAction: jest.fn(async () => ({ok: true, message: 'Feito.'})),
}));
jest.mock('../session/chat', () => ({
  loadExchanges: jest.fn(async () => []),
  saveExchange: jest.fn(async () => {}),
  startNewChat: jest.fn(async () => {}),
  trimExchanges: (history: unknown[]) => history,
}));
jest.mock('../recipes/runRecipe', () => ({runRecipe: jest.fn()}));
jest.mock('../session/agent', () => ({runJarvisAgent: jest.fn()}));
jest.mock('../session/strong', () => ({
  hasStrong: () => false,
  openStrong: jest.fn(),
  closeStrong: jest.fn(async () => {}),
  forgetStrongFailure: jest.fn(),
}));
jest.mock('../session/microphone', () => ({listen: jest.fn()}));
jest.mock('../session/recognizer', () => ({
  transcribe: jest.fn(),
  lastHeard: {raw: '', tier: ''},
}));
jest.mock('../session/voice', () => ({openSpeaker: jest.fn()}));
jest.mock('../session/models', () => {
  class JarvisError extends Error {}
  return {
    JarvisError,
    ensureModel: jest.fn(async () => {}),
    ensureRecognizer: jest.fn(async () => 'base'),
    loadVoiceReady: jest.fn(async () => ({id: 'v', engine: 'system'})),
    releaseIfUnwanted: jest.fn(async () => {}),
  };
});

const bridge = jest.mocked(AssistantBridge);
const states = () => bridge.setIsland.mock.calls.map(([state]) => state);
const spoken: string[] = [];

const hears = (...sentences: Array<string | null>) => {
  for (const sentence of sentences) {
    jest.mocked(listen).mockReturnValueOnce({
      done: Promise.resolve(sentence === null ? null : new Uint8Array(2)),
      finish: () => true,
      stop: () => {},
    });
    if (sentence !== null) {
      jest.mocked(transcribe).mockResolvedValueOnce(sentence);
    }
  }
};

describe('JarvisSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(listen).mockReset();
    jest.mocked(transcribe).mockReset();
    spoken.length = 0;
    jest.mocked(openSpeaker).mockImplementation((_, onStart) => ({
      say: text => {
        spoken.push(text);
        onStart();
      },
      finish: async () => {},
      cancel: async () => {},
    }));
    modelStore.acquireGeneration = jest.fn(async () => ({
      engine: {},
      signal: new AbortController().signal,
      abort: jest.fn(),
      end: jest.fn(),
    })) as unknown as typeof modelStore.acquireGeneration;
  });

  it('carries out a simple order without the model', async () => {
    hears('Abre o YouTube');
    await new JarvisSession().start();
    expect(runAndroidAction).toHaveBeenCalledWith(
      {acao: 'abrir_app', app: 'com.youtube'},
      expect.any(Function),
      false,
    );
    expect(runJarvisAgent).not.toHaveBeenCalled();
    expect(spoken).toEqual(['Abrindo YouTube.']);
    expect(states()).toEqual(
      ['listening', 'processing', 'acting', 'done', 'speaking', 'idle'].flatMap(
        state => (state === 'speaking' ? ['thinking', state] : state),
      ),
    );
    expect(jarvisRuntime.sessionActive).toBe(false);
  });

  it('chains clear steps and gives the model what is left', async () => {
    hears('Abre o YouTube e clica em Entrar', 'Clica em Sair');
    await new JarvisSession().start();
    expect(runAndroidAction).toHaveBeenCalledTimes(2);
    expect(runJarvisAgent).not.toHaveBeenCalled();

    jest
      .mocked(runAndroidAction)
      .mockResolvedValueOnce({ok: false, message: 'Nada.', screen: 'App: X'});
    jest
      .mocked(runJarvisAgent)
      .mockResolvedValue({answer: 'Não achei.', acted: true});
    await new JarvisSession().start();
    expect(jest.mocked(runJarvisAgent).mock.calls[0]![0].progress).toEqual({
      ok: false,
      message: 'Nada.',
      screen: 'App: X',
    });
  });

  it('asks for what is missing and goes on with the answer', async () => {
    hears('me leva até o centro e depois abre o YouTube', 'da cidade');
    jest
      .mocked(runRecipe)
      .mockResolvedValueOnce({
        kind: 'ask',
        text: 'Que centro?',
        field: 'lugar',
      })
      .mockResolvedValueOnce({kind: 'done', text: 'Aqui está.'});
    await new JarvisSession().start();
    expect(jest.mocked(runRecipe).mock.calls[1]![0].values).toEqual({
      lugar: 'da cidade',
    });
    expect(runAndroidAction).toHaveBeenCalledTimes(1);
    expect(runJarvisAgent).not.toHaveBeenCalled();
    expect(spoken).toEqual(['Que centro?', 'Aqui está.', 'Abrindo YouTube.']);
    expect(saveExchange).toHaveBeenCalledTimes(3);
  });

  it('hands a failed recipe to the model, and gives it the chat', async () => {
    const before = [{user: 'oi', answer: 'Oi!'}];
    jest.mocked(loadExchanges).mockResolvedValueOnce(before);
    hears('toca Anitta no Spotify');
    const report = {ok: false, message: 'tocar_musica: falhou'};
    jest.mocked(runRecipe).mockResolvedValueOnce({kind: 'failed', report});
    jest
      .mocked(runJarvisAgent)
      .mockResolvedValue({answer: 'Não deu.', acted: true});
    await new JarvisSession().start();
    expect(jest.mocked(runJarvisAgent).mock.calls[0]![0]).toMatchObject({
      progress: report,
      history: before,
    });
  });

  it('asks aloud before a sensitive step and obeys a spoken yes', async () => {
    hears('manda oi pra Ana', 'sim');
    let allowed: boolean | undefined;
    jest.mocked(runJarvisAgent).mockImplementation(async options => {
      allowed = await options.confirm('Posso tocar em Enviar?');
      options.onAnswer('Enviei.');
      return {answer: 'Enviei.', acted: true};
    });
    await new JarvisSession().start();
    expect(allowed).toBe(true);
    expect(spoken).toEqual(['Posso tocar em Enviar?', 'Enviei.']);
    expect(states()).toContain('confirm');
  });

  it('asks the person in the middle of an order and hands over the answer', async () => {
    hears('manda oi pra Ana', 'a Ana Paula');
    let reply: string | null | undefined;
    jest.mocked(runJarvisAgent).mockImplementation(async options => {
      reply = await options.askPerson?.('Qual Ana?');
      return {answer: 'Pronto.', acted: true};
    });
    await new JarvisSession().start();
    expect(reply).toBe('a Ana Paula');
    expect(spoken).toEqual(['Qual Ana?']);
    expect(listen).toHaveBeenCalledTimes(2);
  });

  it('goes straight to a way it knows, first step included', async () => {
    const order = 'abre o YouTube e entra nos gatos';
    jarvisSettings.setHabits(
      JSON.stringify([
        {
          order,
          steps: [{acao: 'abrir_app', app: 'YouTube'}],
          wantsAnswer: false,
          used: 1,
          at: 0,
        },
      ]),
    );
    hears(order);
    jest
      .mocked(runJarvisAgent)
      .mockResolvedValue({answer: 'Pronto.', acted: true});
    await new JarvisSession().start();
    expect(runAndroidAction).not.toHaveBeenCalled();
    const {habits, progress} = jest.mocked(runJarvisAgent).mock.calls[0]![0];
    expect(progress).toBeUndefined();
    habits!.forget(habits!.all[0]!);
    expect(jarvisSettings.habits).toBe('[]');
  });

  it('tells what it is doing while it does it', async () => {
    hears('me ajuda com o jornal');
    jest.mocked(runJarvisAgent).mockImplementation(async options => {
      options.onSay?.('Vou abrir o jornal.');
      await new Promise(resolve => setTimeout(resolve, 5));
      options.onAction({acao: 'tocar', alvo: 'Esportes'});
      await new Promise(resolve => setTimeout(resolve, 5));
      options.onAnswer('Pronto.');
      return {answer: 'Pronto.', acted: true};
    });
    await new JarvisSession().start();
    expect(spoken).toEqual([
      'Vou abrir o jornal.',
      'Tocando em Esportes.',
      'Pronto.',
    ]);
    jarvisSettings.setNarrates(false);
    spoken.length = 0;
    hears('me ajuda com o jornal');
    await new JarvisSession().start();
    expect(spoken).toEqual(['Pronto.']);
    jarvisSettings.setNarrates(true);
  });

  it('takes silence as a no', async () => {
    hears('manda oi pra Ana', null);
    let allowed: boolean | undefined;
    jest.mocked(runJarvisAgent).mockImplementation(async options => {
      allowed = await options.confirm('Posso tocar em Enviar?');
      return {answer: 'Deixei.', acted: true};
    });
    await new JarvisSession().start();
    expect(allowed).toBe(false);
  });

  it('keeps listening after its own question', async () => {
    hears('manda uma mensagem', null);
    jest.mocked(runJarvisAgent).mockImplementation(async options => {
      options.onAnswer('Para quem?');
      return {answer: 'Para quem?', acted: false};
    });
    await new JarvisSession().start();
    expect(listen).toHaveBeenCalledTimes(2);
  });

  it('closes quietly when nobody speaks', async () => {
    hears(null);
    await new JarvisSession().start();
    expect(states()).toEqual(['listening', 'idle']);
  });

  it('says why the microphone did not open', async () => {
    bridge.prepareMicrophone.mockResolvedValueOnce(false);
    await new JarvisSession().start();
    expect(bridge.setIsland).toHaveBeenLastCalledWith(
      'error',
      expect.stringContaining('microfone'),
      '',
    );
    expect(listen).not.toHaveBeenCalled();
  });

  it('stops at a tap halfway and listens to the correction', async () => {
    const controller = new AbortController();
    modelStore.acquireGeneration = jest.fn(async () => ({
      engine: {},
      signal: controller.signal,
      abort: () => controller.abort(),
      end: jest.fn(),
    })) as unknown as typeof modelStore.acquireGeneration;
    hears('me ajuda com o jornal', 'não, o outro botão');
    const session = new JarvisSession();
    const run = jest.mocked(runJarvisAgent);
    run.mockReset();
    run.mockImplementationOnce(async options => {
      options.onTurn?.(1);
      session.tap();
      expect(options.signal.aborted).toBe(true);
      return {answer: '', acted: true};
    });
    run.mockResolvedValueOnce({answer: 'Pronto.', acted: true});
    await session.start();
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]![0].task).toBe('não, o outro botão');
    expect(run.mock.calls[1]![0].history.at(-1)).toMatchObject({
      answer: 'Parei no meio.',
    });
  });

  it('stops everything on the X', async () => {
    hears('conta uma história');
    const session = new JarvisSession();
    jest.mocked(runJarvisAgent).mockImplementation(async options => {
      options.onAnswer('Era uma vez');
      session.button('cancel');
      return {answer: '', acted: false};
    });
    await session.start();
    expect(listen).toHaveBeenCalledTimes(1);
    expect(states().at(-1)).toBe('idle');
  });
});
