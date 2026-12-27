import React from 'react';
import {PermissionsAndroid, Platform} from 'react-native';

import {runInAction} from 'mobx';

import {fireEvent, render, waitFor} from '../../../jest/test-utils';
import {asrStore, modelStore} from '../../store';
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
    getStatus: jest.fn(),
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
    speaksPortuguese: () => true,
    playSample: jest.fn(async () => {}),
    portugueseVoices: jest.fn(async () => [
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
    jarvisSettings.setUnfinishedJob('');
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

    fireEvent.press(screen.getByText(/Já configurado \(3\)/));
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

  it('lists each voice once and plays the one picked', async () => {
    const screen = render(<AssistantSettingsCard />);
    fireEvent.press(await screen.findByText('Ouvir e falar'));
    fireEvent.press(await screen.findByLabelText('Voz: Voz 1. Trocar'));
    expect(screen.queryByText(/usa internet/)).toBeNull();
    fireEvent.press(screen.getByText('Voz 2'));
    expect(jarvisSettings.voiceId).toBe('pt-br-x-ptd-local');
    await waitFor(() => expect(playSample).toHaveBeenCalled());
  });

  it('picks a model from a list instead of going around', async () => {
    const screen = render(<AssistantSettingsCard />);
    fireEvent.press(await screen.findByText('Pensar e lembrar'));
    fireEvent.press(
      screen.getByLabelText('Modelo rápido: O mesmo do chat. Trocar'),
    );
    expect(screen.getByText('Modelo A')).toBeTruthy();
    fireEvent.press(screen.getByText('Modelo B'));
    expect(jarvisSettings.modelId).toBe('b');

    // The strong one is another field, and cannot be the same model.
    fireEvent.press(screen.getByLabelText(/^Modelo poderoso: Nenhum/));
    expect(screen.queryAllByText('Modelo B')).toHaveLength(1);
    fireEvent.press(screen.getByText('Modelo A'));
    expect(jarvisSettings.strongModelId).toBe('a');
    jarvisSettings.setStrongModelId(null);
  });

  it('turns the internet off in one place', async () => {
    const screen = render(<AssistantSettingsCard />);
    fireEvent.press(
      await screen.findByText('Modo offline, velocidade e tarefas'),
    );
    fireEvent(screen.getByLabelText('Modo offline'), 'valueChange', true);
    expect(jarvisSettings.offline).toBe(true);
    await expect(updateRecipes()).rejects.toThrow('offline');
    jarvisSettings.setOffline(false);
  });

  it('lets a stopped order be dropped', async () => {
    jarvisSettings.setUnfinishedJob(
      JSON.stringify({
        task: 'ver o preço',
        wantsAnswer: true,
        done: [],
        ahead: ['x'],
        notes: [],
        added: [],
        at: Date.now(),
      }),
    );
    const screen = render(<AssistantSettingsCard />);
    fireEvent.press(await screen.findByText('Pensar e lembrar'));
    fireEvent.press(screen.getByText('Cancelar essa tarefa'));
    expect(jarvisSettings.unfinishedJob).toBe('');
    expect(screen.queryByText('Cancelar essa tarefa')).toBeNull();
  });

  it('keeps a voice that exists only online', () => {
    const online = {id: 'pt-br-x-zzz-network', requiresNetwork: true};
    expect(distinctVoices([online] as never)).toEqual([online]);
  });
});
