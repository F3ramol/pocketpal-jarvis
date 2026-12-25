import {modelStore} from '../../store';
import {runAndroidAction} from '../core/AndroidActions';
import {AssistantBridge} from '../native/AssistantBridge';
import {jarvisRuntime} from '../runtime';
import {runJarvisAgent} from '../session/agent';
import {JarvisSession} from '../session/JarvisSession';
import {listen} from '../session/microphone';
import {transcribe} from '../session/recognizer';
import {openSpeaker} from '../session/voice';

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
jest.mock('../session/agent', () => ({runJarvisAgent: jest.fn()}));
jest.mock('../session/microphone', () => ({listen: jest.fn()}));
jest.mock('../session/recognizer', () => ({transcribe: jest.fn()}));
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
