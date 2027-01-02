import {whisperAsrEngine} from '../../services/asr';
import {lastHeard, transcribe} from '../session/recognizer';

jest.mock('../../services/asr', () => ({
  ...jest.requireActual('../../services/asr/constants'),
  whisperAsrEngine: {transcribe: jest.fn()},
}));
jest.mock('../core/AndroidActions', () => ({
  getApps: jest.fn(async () => [{packageName: 'x', label: 'Contatos'}]),
}));

const engine = jest.mocked(whisperAsrEngine.transcribe);
const seconds = (count: number) => new Uint8Array(32_000 * count);

describe('transcribe', () => {
  beforeEach(() => engine.mockReset());

  it('gives a short order a window wide enough to be understood', async () => {
    engine.mockResolvedValue({text: 'Abre o uatizap', language: 'pt'});
    await expect(transcribe(seconds(2), 'base')).resolves.toBe(
      'Abre o WhatsApp',
    );
    expect(engine).toHaveBeenCalledTimes(1);
    const options = engine.mock.calls[0]![1] as Record<string, unknown>;
    expect(options.audioCtx).toBeGreaterThanOrEqual(640);
    expect(options.beamSize).toBeGreaterThan(1);
    expect(lastHeard).toEqual({raw: 'Abre o uatizap', tier: 'base'});
  });

  it('listens again with the whole window when it makes no sense', async () => {
    engine
      .mockResolvedValueOnce({
        text: 'abre a loja abre a loja abre a loja abre a loja',
        language: 'pt',
      })
      .mockResolvedValueOnce({text: 'abre a loja', language: 'pt'});
    await expect(transcribe(seconds(3), 'base')).resolves.toBe('abre a loja');
    expect(engine.mock.calls[1]![1]).toMatchObject({audioCtx: 1500});
  });

  it('leaves everyday words alone when an app sounds like them', async () => {
    engine.mockResolvedValue({text: 'vê os contratos', language: 'pt'});
    await expect(transcribe(seconds(2), 'base')).resolves.toBe(
      'vê os contratos',
    );
  });
});
