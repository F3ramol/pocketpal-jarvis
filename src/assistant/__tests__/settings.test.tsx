import React from 'react';
import {Linking, PermissionsAndroid, Platform} from 'react-native';

import {runInAction} from 'mobx';

import {fireEvent, render, waitFor} from '../../../jest/test-utils';
import {asrStore, modelStore, uiStore} from '../../store';
import {isMicGranted} from '../../utils/asrMicPermission';
import {AssistantBridge} from '../native/AssistantBridge';
import {updateRecipes} from '../recipes/update';
import {distinctVoices, playSample} from '../session/voice';
import {AssistantSettingsCard} from '../settings/AssistantSettingsCard';
import {jarvisSettings} from '../settings/jarvisSettings';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({navigate: mockNavigate}),
}));
jest.mock('../../utils/asrMicPermission', () => ({
  isMicGranted: jest.fn(async () => true),
  ensureMicPermission: jest.fn(async () => 'granted'),
  openMicSettings: jest.fn(async () => {}),
}));
jest.mock('../native/AssistantBridge', () => ({
  AssistantBridge: {
    wikiStatus: jest.fn(async () => ({
      ready: false,
      name: '',
      articles: 0,
      fullText: false,
    })),
    wikiUseFolder: jest.fn(async () => ({
      ready: true,
      name: 'wikipedia_pt_all_nopic_2026-05.zim',
      articles: 1_100_000,
      fullText: true,
      folder: 'Android/media/com.pocketpalai.jarvis',
    })),
    getStatus: jest.fn(),
    setLanguage: jest.fn(async () => {}),
    wikiDownload: jest.fn(async () => {}),
    wikiDownloadCancel: jest.fn(async () => {}),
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
jest.mock('../session/chat', () => ({startNewChat: jest.fn(async () => {})}));
jest.mock('../session/voice', () => {
  const {distinctVoices: distinct, voiceKey} =
    jest.requireActual('../session/voice');
  const voice = (id: string, name: string, requiresNetwork = false) => ({
    id,
    name,
    engine: 'system',
    language: 'pt-BR',
    requiresNetwork,
  });
  return {
    distinctVoices: distinct,
    voiceKey,
    speaksLanguage: () => true,
    playSample: jest.fn(async () => {}),
    systemVoice: jest.fn(async () => null),
    languageVoices: jest.fn(async () => [
      voice('pt-br-x-afs-local', 'Voz 1'),
      voice('pt-br-x-ptd-local', 'Voz 2'),
      voice('pt-br-x-afs-network', 'Voz 1', true),
    ]),
  };
});

const bridge = jest.mocked(AssistantBridge);
const allOn = {
  overlayPermission: true,
  accessibility: true,
  bubbleRunning: false,
  batteryUnrestricted: true,
};
const models = [
  {id: 'a', name: 'Modelo A', isDownloaded: true},
  {id: 'b', name: 'Modelo B', isDownloaded: true},
];

describe('Jarvis settings', () => {
  const os = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    // No internet in tests: the list falls back to the known Wikipedias.
    global.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as never;
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    Object.assign(uiStore, {setLanguage: jest.fn()});
    Platform.OS = 'android';
    jest.mocked(isMicGranted).mockResolvedValue(true);
    bridge.getStatus.mockResolvedValue(allOn);
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    runInAction(() => {
      modelStore.models = models as never;
      asrStore.selectedTier = 'small';
      asrStore.downloadStates.small = 'ready';
    });
    jarvisSettings.setModelId(null);
    jarvisSettings.setVoiceId(null);
    jarvisSettings.setSettingsTab('simple');
  });
  afterEach(() => {
    Platform.OS = os;
  });

  it('is short when everything is ready, and turns the bubble on', async () => {
    const screen = render(<AssistantSettingsCard />);
    await screen.findByText('Tudo pronto para ligar.');
    expect(screen.queryByText('Falta para funcionar')).toBeNull();
    expect(screen.queryByText('Recomendado')).toBeNull();
    fireEvent.press(screen.getByText('Ligar a bolinha'));
    await waitFor(() => expect(bridge.startFloatingButton).toHaveBeenCalled());
  });

  it('says what is missing and keeps what is done within reach', async () => {
    jest.mocked(isMicGranted).mockResolvedValue(false);
    runInAction(() => {
      modelStore.models = [];
      asrStore.downloadStates.small = 'not_installed';
    });
    const screen = render(<AssistantSettingsCard />);
    await screen.findByText('Faltam 3 passos para funcionar.');
    fireEvent.press(screen.getByText('Ligar a bolinha'));
    expect(bridge.startFloatingButton).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText('Ir para Modelos'));
    expect(mockNavigate).toHaveBeenCalledWith('Models');
    fireEvent.press(screen.getByText('Baixar (Small)'));
    await waitFor(() =>
      expect(asrStore.downloadModel).toHaveBeenCalledWith('small'),
    );

    fireEvent.press(screen.getByText(/Já configurado \(4\)/));
    fireEvent.press(screen.getByLabelText('Bateria sem restrições: Rever'));
    await waitFor(() => expect(bridge.openBatterySettings).toHaveBeenCalled());
  });

  it('says so when Android does not answer', async () => {
    bridge.getStatus.mockRejectedValue(new Error('x'));
    jest.spyOn(PermissionsAndroid, 'check').mockRejectedValue(new Error('x'));
    const screen = render(<AssistantSettingsCard />);
    await screen.findByText(/Não consegui ver as permissões/);
    expect(screen.queryByText('Recomendado')).toBeNull();
  });

  it('says where to put the Wikipedia and finds it there', async () => {
    jest.mocked(AssistantBridge.wikiStatus).mockResolvedValueOnce({
      ready: false,
      name: 'wikipedia.zim',
      articles: 0,
      fullText: false,
      problem:
        'O Android não deixa o Jarvis abrir arquivos fora da pasta dele.',
      folder: 'Android/media/com.pocketpalai.jarvis',
    });
    const screen = render(<AssistantSettingsCard />);
    fireEvent.press(await screen.findByText('Wikipédia no celular'));
    expect(
      (await screen.findAllByText(/fora da pasta dele/)).length,
    ).toBeGreaterThan(0);
    fireEvent.press(screen.getByText(/Baixar outra língua/));
    expect(
      await screen.findByText(/Android\/media\/com\.pocketpalai\.jarvis/),
    ).toBeTruthy();
    fireEvent.press(screen.getByText('Procurar o arquivo de novo'));
    await screen.findByText('Pronto. O assistente já pode pesquisar nela.');
    expect(AssistantBridge.wikiUseFolder).toHaveBeenCalled();
  });

  it('lists each voice once and plays the one picked', async () => {
    const screen = render(<AssistantSettingsCard />);
    fireEvent.press(await screen.findByText('Voz'));
    fireEvent.press(await screen.findByLabelText('Voz: Voz 1. Trocar'));
    expect(screen.queryByText(/usa internet/)).toBeNull();
    fireEvent.press(screen.getByText('Voz 2'));
    expect(jarvisSettings.voiceId).toBe('pt-br-x-ptd-local');
    await waitFor(() => expect(playSample).toHaveBeenCalled());
  });

  it('picks a model from a list instead of going around', async () => {
    const screen = render(<AssistantSettingsCard />);
    fireEvent.press(await screen.findByText('IA e internet'));
    fireEvent.press(screen.getByLabelText('Modelo: O mesmo do chat. Trocar'));
    expect(screen.getByText('Modelo A')).toBeTruthy();
    fireEvent.press(screen.getByText('Modelo B'));
    expect(jarvisSettings.modelId).toBe('b');
    // There is one model only: nothing else to choose.
    expect(screen.queryByText(/poderoso/)).toBeNull();
  });

  it('turns the internet off in one place', async () => {
    const screen = render(<AssistantSettingsCard />);
    fireEvent.press(await screen.findByText('IA e internet'));
    fireEvent(screen.getByLabelText('Modo offline'), 'valueChange', true);
    expect(jarvisSettings.offline).toBe(true);
    await expect(updateRecipes()).rejects.toThrow('offline');
    jarvisSettings.setOffline(false);
    // Only one offline switch in the whole card.
    fireEvent.press(screen.getByText('Avançado'));
    fireEvent.press(await screen.findByText('Velocidade e atalhos'));
    expect(screen.queryByLabelText('Modo offline')).toBeNull();
  });

  it('keeps the rare things in Advanced, with About', async () => {
    const screen = render(<AssistantSettingsCard />);
    await screen.findByText('IA e internet');
    expect(screen.queryByText('Pensar e lembrar')).toBeNull();
    fireEvent.press(screen.getByText('Avançado'));
    fireEvent.press(await screen.findByText('Pensar e lembrar'));
    fireEvent(
      screen.getByLabelText('Pensar antes de agir'),
      'valueChange',
      false,
    );
    expect(jarvisSettings.thinks).toBe(false);
    jarvisSettings.setThinks(true);
    fireEvent.press(screen.getByText('Sobre'));
    expect(screen.getByText(/baseado no PocketPal AI/)).toBeTruthy();
    fireEvent.press(screen.getByText('github.com/a-ghorbani/pocketpal-ai'));
    expect(Linking.openURL).toHaveBeenCalledWith(
      'https://github.com/a-ghorbani/pocketpal-ai',
    );
  });

  it('switches everything to English', async () => {
    const screen = render(<AssistantSettingsCard />);
    fireEvent.press(await screen.findByText('English'));
    expect(await screen.findByText('Simple')).toBeTruthy();
    expect(screen.getByText('AI and internet')).toBeTruthy();
    expect(AssistantBridge.setLanguage).toHaveBeenCalledWith('en');
    expect(uiStore.setLanguage).toHaveBeenCalledWith('en');
    fireEvent.press(screen.getByText('Português'));
    expect(await screen.findByText('Simples')).toBeTruthy();
  });

  it('keeps a voice that exists only online', () => {
    const online = {id: 'pt-br-x-zzz-network', requiresNetwork: true};
    expect(distinctVoices([online] as never)).toEqual([online]);
  });
});
