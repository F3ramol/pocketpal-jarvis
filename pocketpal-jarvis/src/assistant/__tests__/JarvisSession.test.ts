import {modelStore} from '../../store';
import {runAndroidAction} from '../core/AndroidActions';
import {AssistantBridge} from '../native/AssistantBridge';
import {jarvisRuntime} from '../runtime';
import {loadExchanges, saveExchange} from '../session/chat';
import {JarvisSession} from '../session/JarvisSession';
import {ContextTooSmall, runLoop} from '../session/loop';
import {listen} from '../session/microphone';
import {transcribe} from '../session/recognizer';
import {openSpeaker} from '../session/voice';

jest.mock('../../utils/asrMicPermission', () => ({
  isMicGranted: jest.fn(async () => true),
}));
jest.mock('../native/AssistantBridge', () => ({
  AssistantBridge: {
    setReasoning: jest.fn(),
    wikiStatus: jest.fn(async () => ({
      ready: false,
      name: '',
      articles: 0,
      fullText: false,
    })),
    setIsland: jest.fn(),
    isLocked: jest.fn(async () => false),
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
jest.mock('../session/loop', () => ({
  runLoop: jest.fn(),
  ContextTooSmall: class extends Error {},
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
    chatSettings: jest.fn(async () => ({
      temperature: 0.7,
      enable_thinking: true,
    })),
    ensureRecognizer: jest.fn(async () => 'base'),
    loadVoiceReady: jest.fn(async () => ({id: 'v', engine: 'system'})),
    releaseIfUnwanted: jest.fn(async () => {}),
  };
});

const bridge = jest.mocked(AssistantBridge);
const states = () => bridge.setIsland.mock.calls.map(([state]) => state);
const spoken: string[] = [];
const loop = jest.mocked(runLoop);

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

  it('gives every order to the model, even the simple ones', async () => {
    hears('Abre o YouTube');
    loop.mockImplementation(async options => {
      options.onText('Abri.');
      options.onTurnEnd?.();
      return {answer: 'Abri.', acted: true, action: 'abri o YouTube'};
    });
    await new JarvisSession().start();
    expect(loop).toHaveBeenCalledTimes(1);
    expect(loop.mock.calls[0]![0]).toMatchObject({
      order: 'Abre o YouTube',
      settings: {temperature: 0.7, enable_thinking: true},
    });
    expect(runAndroidAction).not.toHaveBeenCalled();
    expect(spoken).toEqual(['Abri.']);
    expect(saveExchange).toHaveBeenCalledWith({
      user: 'Abre o YouTube',
      answer: 'Abri.',
      action: 'abri o YouTube',
    });
    expect(states()[0]).toBe('listening');
    expect(states().at(-1)).toBe('idle');
    expect(jarvisRuntime.sessionActive).toBe(false);
  });

  it('stops on "para" without asking the model', async () => {
    hears('para');
    await new JarvisSession().start();
    expect(loop).not.toHaveBeenCalled();
  });

  it('gives the model the chat so far', async () => {
    const before = [{user: 'oi', answer: 'Oi!'}];
    jest.mocked(loadExchanges).mockResolvedValueOnce(before);
    hears('e amanhã?');
    loop.mockResolvedValue({answer: 'Sol.', acted: false});
    await new JarvisSession().start();
    expect(loop.mock.calls[0]![0].history).toEqual(before);
  });

  it('says what the model says, in order, turn after turn', async () => {
    hears('me ajuda com o jornal');
    loop.mockImplementation(async options => {
      options.onText('Vou abrir ');
      options.onText('o jornal.');
      options.onTurnEnd?.();
      await new Promise(resolve => setTimeout(resolve, 5));
      options.onText('Achei esportes.');
      options.onTurnEnd?.();
      options.onText('Pronto.');
      options.onTurnEnd?.();
      return {answer: 'Pronto.', acted: true};
    });
    await new JarvisSession().start();
    expect(spoken).toEqual([
      'Vou abrir ',
      'o jornal.',
      'Achei esportes.',
      'Pronto.',
    ]);
    expect(loop.mock.calls[0]![0].speakWhileWorking).toBe(true);
  });

  it('never falls behind the work: what waited too long is left out', async () => {
    jest.mocked(openSpeaker).mockImplementation((_, onStart) => ({
      say: text => {
        spoken.push(text);
        onStart();
      },
      // Each sentence takes a while to be said.
      finish: () => new Promise(resolve => setTimeout(resolve, 60)),
      cancel: async () => {},
    }));
    hears('me ajuda com o jornal');
    loop.mockImplementation(async options => {
      options.onText('Vou abrir o jornal.');
      options.onTurnEnd?.();
      await new Promise(resolve => setTimeout(resolve, 10));
      // Still waiting for the first one when the answer comes.
      options.onText('Achei esportes.');
      options.onTurnEnd?.();
      await new Promise(resolve => setTimeout(resolve, 10));
      options.onText('Pronto.');
      options.onTurnEnd?.();
      return {answer: 'Pronto.', acted: true};
    });
    await new JarvisSession().start();
    expect(spoken).toEqual(['Vou abrir o jornal.', 'Pronto.']);
  });

  it('says every sentence when each comes after the last one ended', async () => {
    jest.mocked(openSpeaker).mockImplementation((_, onStart) => ({
      say: text => {
        spoken.push(text);
        onStart();
      },
      finish: () => new Promise(resolve => setTimeout(resolve, 20)),
      cancel: async () => {},
    }));
    hears('me ajuda com o jornal');
    loop.mockImplementation(async options => {
      options.onText('Vou abrir o jornal.');
      options.onTurnEnd?.();
      await new Promise(resolve => setTimeout(resolve, 50));
      options.onText('Achei esportes.');
      options.onTurnEnd?.();
      await new Promise(resolve => setTimeout(resolve, 50));
      options.onText('Pronto.');
      options.onTurnEnd?.();
      return {answer: 'Pronto.', acted: true};
    });
    await new JarvisSession().start();
    expect(spoken).toEqual([
      'Vou abrir o jornal.',
      'Achei esportes.',
      'Pronto.',
    ]);
  });

  it('shows what it thought under the island', async () => {
    hears('quem foi Santos Dumont');
    loop.mockImplementation(async options => {
      options.onReasoning?.('Pensou: procurar na Wikipédia');
      options.onText('Um inventor.');
      options.onTurnEnd?.();
      return {answer: 'Um inventor.', acted: false};
    });
    await new JarvisSession().start();
    expect(bridge.setReasoning).toHaveBeenCalledWith(
      'Pensou: procurar na Wikipédia',
    );
  });

  it('asks aloud before a sensitive step and obeys a spoken yes', async () => {
    hears('manda oi pra Ana', 'sim');
    let allowed: boolean | undefined;
    loop.mockImplementation(async options => {
      allowed = await options.confirm('Posso tocar em Enviar?');
      options.onText('Enviei.');
      options.onTurnEnd?.();
      return {answer: 'Enviei.', acted: true};
    });
    await new JarvisSession().start();
    expect(allowed).toBe(true);
    expect(spoken).toEqual(['Posso tocar em Enviar?', 'Enviei.']);
    expect(states()).toContain('confirm');
  });

  it('finishes what it was saying before it asks', async () => {
    hears('manda oi pra Ana', 'a Ana Paula');
    let reply: string | null | undefined;
    loop.mockImplementation(async options => {
      options.onText('Tem duas Anas.');
      options.onTurnEnd?.();
      reply = await options.askPerson?.('Qual Ana?');
      return {answer: 'Pronto.', acted: true};
    });
    await new JarvisSession().start();
    expect(reply).toBe('a Ana Paula');
    expect(spoken).toEqual(['Tem duas Anas.', 'Qual Ana?']);
    expect(listen).toHaveBeenCalledTimes(2);
  });

  it('takes silence as a no', async () => {
    hears('manda oi pra Ana', null);
    let allowed: boolean | undefined;
    loop.mockImplementation(async options => {
      allowed = await options.confirm('Posso tocar em Enviar?');
      return {answer: 'Deixei.', acted: true};
    });
    await new JarvisSession().start();
    expect(allowed).toBe(false);
  });

  it('keeps listening after its own question', async () => {
    hears('manda uma mensagem', null);
    loop.mockImplementation(async options => {
      options.onText('Para quem?');
      options.onTurnEnd?.();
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
    loop.mockReset();
    loop.mockImplementationOnce(async options => {
      options.onTool?.('Tocando em Esportes');
      session.tap();
      expect(options.signal.aborted).toBe(true);
      return {answer: '', acted: true, action: 'toquei em Esportes'};
    });
    loop.mockResolvedValueOnce({answer: 'Pronto.', acted: true});
    await session.start();
    expect(loop).toHaveBeenCalledTimes(2);
    expect(loop.mock.calls[1]![0].order).toBe('não, o outro botão');
    expect(loop.mock.calls[1]![0].history.at(-1)).toMatchObject({
      answer: 'Parei no meio.',
      action: 'toquei em Esportes',
    });
  });

  it('says aloud that the context is too small', async () => {
    hears('oi');
    const error = new ContextTooSmall(2048);
    error.message = 'Aumente para 8192.';
    loop.mockRejectedValueOnce(error);
    await new JarvisSession().start();
    expect(spoken).toEqual(['Aumente para 8192.']);
  });

  it('stops everything on the X', async () => {
    hears('conta uma história');
    const session = new JarvisSession();
    loop.mockImplementation(async options => {
      options.onText('Era uma vez');
      session.button('cancel');
      return {answer: '', acted: false};
    });
    await session.start();
    expect(listen).toHaveBeenCalledTimes(1);
    expect(states().at(-1)).toBe('idle');
  });
});
