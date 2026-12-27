import {initLlama} from 'llama.rn';
import {runInAction} from 'mobx';

import NativeHardwareInfo from '../../specs/NativeHardwareInfo';
import {modelStore} from '../../store';
import {closeStrong, hasStrong, openStrong} from '../session/strong';
import {jarvisSettings} from '../settings/jarvisSettings';

const release = jest.fn(async () => {});
const free = jest.mocked(NativeHardwareInfo.getAvailableMemory);

describe('the strong model', () => {
  beforeEach(async () => {
    await closeStrong();
    jest.clearAllMocks();
    free.mockResolvedValue(8e9);
    jest.mocked(initLlama).mockResolvedValue({release} as never);
    modelStore.getModelFullPath = jest.fn(async () => '/big.gguf');
    modelStore.getEffectiveContextInitParams = jest.fn(async () => ({
      n_ctx: 8192,
    })) as never;
    runInAction(() => {
      modelStore.models = [
        {id: 'small', name: 'P', isDownloaded: true, size: 3e8},
        {id: 'big', name: 'G', isDownloaded: true, size: 3e9},
      ] as never;
      modelStore.activeModelId = 'small';
    });
    jarvisSettings.setStrongModelId('big');
  });

  it('is loaded once, when asked for, and freed at the end', async () => {
    expect(hasStrong()).toBe(true);
    expect(initLlama).not.toHaveBeenCalled();
    const [first, second] = await Promise.all([openStrong(), openStrong()]);
    expect(first).toBe(second);
    expect(first).not.toBeNull();
    expect(initLlama).toHaveBeenCalledTimes(1);
    await closeStrong();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('does not exist when it is the fast one, or nobody chose it', () => {
    jarvisSettings.setStrongModelId('small');
    expect(hasStrong()).toBe(false);
    jarvisSettings.setStrongModelId(null);
    expect(hasStrong()).toBe(false);
  });

  it('is left out, with the reason, when it does not fit', async () => {
    free.mockResolvedValue(1e9);
    await expect(openStrong()).resolves.toBeNull();
    expect(initLlama).not.toHaveBeenCalled();
    expect(jarvisSettings.strongProblem).toContain('Não coube');
    // Not tried again in the same conversation, but in the next one yes.
    expect(hasStrong()).toBe(false);
    await closeStrong();
    expect(hasStrong()).toBe(true);
  });

  it('is left out when it fails to load', async () => {
    jest.mocked(initLlama).mockRejectedValue(new Error('x'));
    await expect(openStrong()).resolves.toBeNull();
    expect(jarvisSettings.strongProblem).toContain('Não consegui carregar');
  });
});
