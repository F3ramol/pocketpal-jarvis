import type {Voice} from '../../services/tts';
import {narrate} from '../core/narrate';
import {Narrator} from '../session/narrator';
import {openSpeaker} from '../session/voice';

jest.mock('../session/voice', () => ({openSpeaker: jest.fn()}));

describe('narrate', () => {
  it('tells a step in a few words', () => {
    expect(narrate({acao: 'abrir_app', app: 'YouTube'})).toBe(
      'Abrindo YouTube.',
    );
    expect(narrate({acao: 'tocar', alvo: 'Ana, 3 mensagens, ontem'})).toBe(
      'Tocando em Ana.',
    );
    expect(narrate({acao: 'tocar', alvo: 'ícone em cima à direita'})).toBe(
      'Tocando no ícone em cima à direita.',
    );
    expect(narrate({acao: 'digitar', texto: 'arroz'})).toBe(
      'Escrevendo arroz.',
    );
    // A number means nothing to who is listening.
    expect(narrate({acao: 'tocar', alvo: '3'})).toBeNull();
  });
});

describe('Narrator', () => {
  const said: string[] = [];
  let ends: Array<() => void> = [];
  const flush = () => new Promise(resolve => setImmediate(resolve));

  beforeEach(() => {
    said.length = 0;
    ends = [];
    jest.mocked(openSpeaker).mockImplementation(() => ({
      say: text => {
        said.push(text);
      },
      finish: () => new Promise<void>(resolve => ends.push(resolve)),
      cancel: async () => {},
    }));
  });

  const narrator = () => {
    const one = new Narrator();
    one.use(Promise.resolve({id: 'v'} as Voice));
    return one;
  };

  it('keeps only the newest while it is speaking', async () => {
    const one = narrator();
    one.say('a');
    await flush();
    one.say('b');
    one.say('c');
    ends[0]!();
    await flush();
    expect(said).toEqual(['a', 'c']);
  });

  it('gives way to another voice, even in the middle', async () => {
    jest.useFakeTimers({doNotFake: ['setImmediate']});
    const one = narrator();
    one.say('a');
    await flush();
    one.say('b');
    const quiet = one.quiet();
    await jest.advanceTimersByTimeAsync(2000);
    await quiet;
    jest.useRealTimers();
    await flush();
    expect(said).toEqual(['a']);
    one.say('c');
    await flush();
    expect(said).toEqual(['a', 'c']);
  });
});
