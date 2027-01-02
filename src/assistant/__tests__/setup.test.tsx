import React from 'react';
import {Platform} from 'react-native';

import {fireEvent, render, waitFor} from '../../../jest/test-utils';
import {modelStore, uiStore} from '../../store';
import {parseFastCommand} from '../core/commands';
import {AssistantBridge} from '../native/AssistantBridge';
import {jarvisSettings} from '../settings/jarvisSettings';
import {
  gigabytes,
  KNOWN,
  loadEditions,
  parseList,
  sortEditions,
} from '../setup/catalog';
import {fits, ramInGB, RECOMMENDED} from '../setup/models';
import {SetupGuide} from '../setup/SetupGuide';

jest.mock('../../utils/asrMicPermission', () => ({
  isMicGranted: jest.fn(async () => true),
  ensureMicPermission: jest.fn(async () => 'granted'),
  openMicSettings: jest.fn(async () => {}),
}));
jest.mock('../native/AssistantBridge', () => ({
  AssistantBridge: {
    getStatus: jest.fn(async () => ({
      overlayPermission: true,
      accessibility: false,
      bubbleRunning: false,
      batteryUnrestricted: false,
    })),
    setLanguage: jest.fn(),
    wikiDownload: jest.fn(async () => true),
    wikiDownloadCancel: jest.fn(async () => true),
    wikiDownloadProgress: jest.fn(async () => ({
      state: 'none',
      done: 0,
      total: 0,
      reason: 0,
      name: '',
    })),
    startFloatingButton: jest.fn(async () => {}),
    stopFloatingButton: jest.fn(async () => {}),
    openOverlayPermissionSettings: jest.fn(async () => {}),
    openAccessibilitySettings: jest.fn(async () => {}),
    openAppDetails: jest.fn(async () => {}),
    openBatterySettings: jest.fn(async () => {}),
    openVoiceSettings: jest.fn(async () => {}),
  },
}));
jest.mock('../session/voice', () => ({
  languageVoices: jest.fn(async () => [{id: 'v', name: 'Voz'}]),
  systemVoice: jest.fn(async () => null),
  speaksLanguage: () => true,
}));
jest.mock('react-native-device-info', () => ({
  getTotalMemory: jest.fn(() => Promise.resolve(5.6 * 1024 ** 3)),
  getFreeDiskStorage: jest.fn(() => Promise.resolve(20 * 1024 ** 3)),
}));

const LISTING = `
<a href="wikipedia_pt_all_nopic_2025-11.zim">wikipedia_pt_all_nopic_2025-11.zim</a>  2025-11-20 10:11  6.4G
<a href="wikipedia_pt_all_nopic_2026-05.zim">wikipedia_pt_all_nopic_2026-05.zim</a>  2026-05-14 08:00  6.6G
<a href="wikipedia_pt_all_maxi_2026-05.zim">wikipedia_pt_all_maxi_2026-05.zim</a>  2026-05-14 08:00  30G
<a href="wikipedia_en_all_nopic_2026-06.zim">wikipedia_en_all_nopic_2026-06.zim</a>  2026-06-02 01:00  49G
<a href="wikipedia_zh-min-nan_all_nopic_2026-01.zim">wikipedia_zh-min-nan_all_nopic_2026-01.zim</a>  2026-01-03 01:00  412M
`;

describe('the Wikipedia list', () => {
  it('keeps the newest text-only copy of each language', () => {
    const found = parseList(LISTING);
    expect(found.map(e => e.file)).toEqual([
      'wikipedia_pt_all_nopic_2026-05.zim',
      'wikipedia_en_all_nopic_2026-06.zim',
      'wikipedia_zh-min-nan_all_nopic_2026-01.zim',
    ]);
    const pt = found[0]!;
    expect(pt.url).toBe(
      'https://download.kiwix.org/zim/wikipedia/wikipedia_pt_all_nopic_2026-05.zim',
    );
    // Kiwix writes sizes in binary units: 6.6G is 6.6 × 1024³.
    expect(pt.bytes).toBe(Math.round(6.6 * 1024 ** 3));
    expect(found[2]!.bytes).toBe(Math.round(412 * 1024 ** 2));
  });

  it('puts the chosen language first', () => {
    const sorted = sortEditions(parseList(LISTING), 'en');
    expect(sorted[0]!.lang).toBe('en');
    expect(sortEditions(KNOWN, 'pt')[0]!.lang).toBe('pt');
  });

  it('falls back to the known ones without internet', async () => {
    const offline = await loadEditions(
      jest.fn(async () => {
        throw new Error('offline');
      }) as never,
    );
    expect(offline.live).toBe(false);
    expect(offline.editions).toBe(KNOWN);
    const live = await loadEditions(
      jest.fn(async () => ({ok: true, text: async () => LISTING})) as never,
    );
    expect(live.live).toBe(true);
    expect(live.editions).toHaveLength(3);
  });

  it('writes sizes the local way', () => {
    expect(gigabytes(6.6 * 1024 ** 3, 'pt-BR')).toBe('6,6 GB');
    expect(gigabytes(49 * 1024 ** 3, 'en-US')).toBe('49 GB');
  });
});

describe('the recommended models', () => {
  it('says whether the phone has memory enough', () => {
    const [small, heavy] = RECOMMENDED;
    expect(heavy!.heavy).toBe(true);
    expect(small!.heavy).toBe(false);
    // An "8 GB" phone reports about 7.4 GB.
    expect(ramInGB(7.4 * 1024 ** 3)).toBe(8);
    expect(fits(heavy!, 8)).toBe(true);
    expect(fits(heavy!, 6)).toBe(false);
    expect(fits(small!, 4)).toBe(true);
    expect(fits(heavy!, null)).toBeNull();
  });

  it('downloads exactly the files that were tested', () => {
    for (const {entry} of RECOMMENDED) {
      expect(entry.downloadUrl).toBe(
        `https://huggingface.co/${entry.repo}/resolve/main/${entry.filename}`,
      );
      expect(entry.filename).toMatch(/\.gguf$/);
    }
  });
});

describe('English orders', () => {
  afterEach(() => jarvisSettings.setLanguage('pt'));

  it('understands the simple ones and leaves the rest to the model', () => {
    jarvisSettings.setLanguage('en');
    const apps = [{packageName: 'com.whatsapp', label: 'WhatsApp'}];
    expect(parseFastCommand('stop', apps)).toEqual({kind: 'stop'});
    expect(parseFastCommand('Hey Jarvis, new chat', apps)).toEqual({
      kind: 'forget',
    });
    expect(parseFastCommand('open WhatsApp please', apps)).toMatchObject({
      kind: 'act',
      action: {acao: 'abrir_app', app: 'com.whatsapp'},
      done: 'Opening WhatsApp.',
    });
    expect(
      parseFastCommand('what time is it', apps, new Date(2027, 0, 2, 9, 5)),
    ).toEqual({kind: 'say', text: 'It is 9:05.'});
    expect(parseFastCommand('who was Pedro Alvares Cabral', apps)).toBeNull();
  });

  it('still stops in Portuguese when English is chosen, and the other way', () => {
    jarvisSettings.setLanguage('en');
    expect(parseFastCommand('para', [])).toEqual({kind: 'stop'});
    jarvisSettings.setLanguage('pt');
    expect(parseFastCommand('stop', [])).toEqual({kind: 'stop'});
  });
});

describe('the first start', () => {
  const os = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    // No internet in tests: the list falls back to the known Wikipedias.
    global.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as never;
    Platform.OS = 'android';
    Object.assign(uiStore, {
      setLanguage: jest.fn(),
      completeOnboarding: jest.fn(),
    });
    jarvisSettings.setLanguage('pt');
    jarvisSettings.redoSetup();
  });
  afterEach(() => {
    Platform.OS = os;
  });

  it('walks through language, AI, Wikipedia and permissions', async () => {
    const screen = render(<SetupGuide />);
    expect(screen.getByText('OAIJP')).toBeTruthy();
    expect(screen.getByText('Offline AI Jarvis Program')).toBeTruthy();
    fireEvent.press(screen.getByText('Continuar'));

    // A 6 GB phone: the light model fits, the heavy one does not.
    await screen.findByText(/Pesado na memória RAM/);
    expect((await screen.findAllByText(/6 GB/)).length).toBeGreaterThan(0);
    expect(screen.getByText('Suficiente')).toBeTruthy();
    expect(screen.getByText('Insuficiente')).toBeTruthy();
    fireEvent.press(screen.getByText('Continuar'));

    // Wikipedia: Portuguese first, with its size and whether it fits.
    await screen.findByText('Wikipédia sem internet');
    fireEvent.press(await screen.findByText('Baixar esta'));
    await waitFor(() =>
      expect(AssistantBridge.wikiDownload).toHaveBeenCalledWith(
        expect.stringMatching(/wikipedia_pt_all_nopic_.*\.zim$/),
        expect.stringMatching(/^wikipedia_pt_all_nopic_/),
        true,
      ),
    );
    expect(screen.getByText('Cabe no seu celular')).toBeTruthy();
    fireEvent.press(screen.getByText('Continuar (ou pular)'));

    // Every permission says why, and what it does not do.
    await screen.findByText('Permissões');
    expect(screen.getByText(/nada é gravado nem enviado/)).toBeTruthy();
    expect(
      screen.getByText(/nunca lê nem escreve em campos de senha/),
    ).toBeTruthy();
    fireEvent.press(screen.getByText('Continuar'));

    await screen.findByText('Tudo pronto');
    fireEvent.press(screen.getByText('Começar'));
    expect(jarvisSettings.setupDone).toBe(true);
    expect(uiStore.completeOnboarding).toHaveBeenCalled();
  });

  it('switches to English on the first screen', async () => {
    const screen = render(<SetupGuide />);
    fireEvent.press(screen.getByText('English'));
    expect(await screen.findByText('Continue')).toBeTruthy();
    expect(jarvisSettings.language).toBe('en');
    expect(jarvisSettings.wikiLanguage).toBe('en');
    fireEvent.press(screen.getByText('Skip'));
    expect(jarvisSettings.setupDone).toBe(true);
    jarvisSettings.setWikiLanguage('pt');
  });

  it('downloads a recommended model and uses it', async () => {
    const added = {id: 'lfm', isDownloaded: false};
    Object.assign(modelStore, {
      registerOnboardingPalModel: jest.fn(async () => added),
      checkSpaceAndDownload: jest.fn(async () => {}),
    });
    const screen = render(<SetupGuide />);
    fireEvent.press(screen.getByText('Continuar'));
    const [download] = await screen.findAllByText(/^Baixar \(\d+ MB\)$/);
    fireEvent.press(download!);
    await waitFor(() =>
      expect(modelStore.checkSpaceAndDownload).toHaveBeenCalledWith('lfm'),
    );
    expect(modelStore.registerOnboardingPalModel).toHaveBeenCalledWith(
      RECOMMENDED[0]!.entry,
    );
    expect(jarvisSettings.modelId).toBe('lfm');
    jarvisSettings.setModelId(null);
  });
});
