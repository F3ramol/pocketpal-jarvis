import React, {useCallback, useEffect, useState} from 'react';
import {AppState, PermissionsAndroid, Platform, View} from 'react-native';

import {useNavigation, type NavigationProp} from '@react-navigation/native';
import {observer} from 'mobx-react';
import {Button, Text} from 'react-native-paper';

import type {AsrTier} from '../../services/asr';
import {asrStore, modelStore} from '../../store';
import {
  ensureMicPermission,
  isMicGranted,
  openMicSettings,
} from '../../utils/asrMicPermission';
import {ROUTES} from '../../utils/navigationConstants';
import {AssistantBridge, type AssistantStatus} from '../native/AssistantBridge';
import {portugueseVoices} from '../session/voice';

import {Hint, More, Panel, styles, useTask} from './ui';

interface Step {
  title: string;
  hint: string;
  done: boolean;
  /** Without it a tap on the bubble could only end in an error. */
  needed: boolean;
  action: string;
  onPress: () => void;
  extra?: {action: string; onPress: () => void};
}

const Row = ({step}: {step: Step}) => (
  <View style={styles.block}>
    <Text variant="titleSmall">
      {step.done ? '✓' : '○'} {step.title}
    </Text>
    {step.done ? null : <Hint>{step.hint}</Hint>}
    <View style={styles.row}>
      <Button
        compact
        mode={step.done ? 'text' : 'outlined'}
        accessibilityLabel={`${step.title}: ${step.done ? 'Rever' : step.action}`}
        onPress={step.onPress}>
        {step.done ? 'Rever' : step.action}
      </Button>
      {!step.done && step.extra ? (
        <Button compact mode="text" onPress={step.extra.onPress}>
          {step.extra.action}
        </Button>
      ) : null}
    </View>
  </View>
);

const canReadContacts = async () =>
  PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CONTACTS);

/** Turns Jarvis on, and shows only what still stands in the way. */
export const SetupPanel = observer(() => {
  const navigation = useNavigation<NavigationProp<Record<string, undefined>>>();
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [unknown, setUnknown] = useState(false);
  const [mic, setMic] = useState(false);
  const [people, setPeople] = useState(false);
  const [hasVoice, setHasVoice] = useState(true);

  const refresh = useCallback(async () => {
    const [nextStatus, micGranted, contacts, voices] = await Promise.all([
      AssistantBridge.getStatus().catch(() => null),
      // One check that fails must not hide what the others found.
      isMicGranted().catch(() => false),
      canReadContacts().catch(() => false),
      portugueseVoices(true).catch(() => null),
    ]);
    setStatus(nextStatus);
    setUnknown(nextStatus === null);
    setMic(micGranted);
    setPeople(contacts);
    setHasVoice(voices?.length !== 0);
  }, []);
  const {run, message} = useTask(refresh);

  useEffect(() => {
    refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refresh();
      }
    });
    return () => subscription.remove();
  }, [refresh]);

  const allowMic = run(async () => {
    if (mic || (await ensureMicPermission()) === 'blocked') {
      await openMicSettings();
    }
  });

  const allowPeople = run(async () => {
    if (people) {
      return AssistantBridge.openAppDetails();
    }
    const {READ_CONTACTS, CALL_PHONE} = PermissionsAndroid.PERMISSIONS;
    const answers = await PermissionsAndroid.requestMultiple([
      READ_CONTACTS,
      CALL_PHONE,
    ]);
    if (answers[READ_CONTACTS] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
      await AssistantBridge.openAppDetails();
    }
  });

  const toggleBubble = run(async () => {
    if (status?.bubbleRunning) {
      await AssistantBridge.stopFloatingButton();
      return;
    }
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      // Without it the island still works; only the notification is hidden.
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
    }
    await AssistantBridge.startFloatingButton();
  });

  const hearing = asrStore.isSelectedTierReady;
  const downloading = Object.entries(asrStore.downloadStates).find(
    ([, state]) => state === 'downloading',
  )?.[0] as AsrTier | undefined;
  const steps: Step[] = [
    {
      title: 'Microfone',
      hint: 'Para o Jarvis ouvir você.',
      done: mic,
      needed: true,
      action: 'Permitir',
      onPress: allowMic,
    },
    {
      title: 'Aparecer sobre outros apps',
      hint: 'Para mostrar a bolinha e a ilha.',
      done: !!status?.overlayPermission,
      needed: true,
      action: 'Permitir',
      onPress: run(AssistantBridge.openOverlayPermissionSettings),
    },
    {
      title: 'Modelo de conversa',
      hint: 'É quem pensa. Baixe ou importe um na tela Modelos.',
      done: modelStore.availableModels.length > 0,
      needed: true,
      action: 'Ir para Modelos',
      onPress: () => navigation.navigate(ROUTES.MODELS),
    },
    ...(hearing
      ? []
      : [
          {
            title: 'Reconhecimento de voz',
            hint: downloading
              ? `Baixando: ${Math.round(asrStore.downloadProgress[downloading] * 100)}%.`
              : asrStore.downloadStates.small === 'error'
                ? 'O download falhou. Confira a internet e o espaço livre.'
                : 'Transforma sua fala em texto, sem internet. Dá para trocar em “Ouvir e falar”.',
            done: false,
            needed: true,
            action: downloading ? 'Aguarde' : 'Baixar (Small)',
            // Better than Base at Portuguese with names in English.
            onPress: run(() => asrStore.downloadModel('small')),
          },
        ]),
    {
      title: 'Controlar a tela (acessibilidade)',
      hint: 'Ative “Assistente Jarvis” na lista. Se aparecer “configuração restrita”: toque em Desbloquear, depois em ⋮ e em “Permitir configurações restritas”, e tente de novo.',
      done: !!status?.accessibility,
      needed: false,
      action: 'Ativar',
      onPress: run(AssistantBridge.openAccessibilitySettings),
      extra: {
        action: 'Desbloquear',
        onPress: run(AssistantBridge.openAppDetails),
      },
    },
    {
      title: 'Contatos e ligações',
      hint: 'Para mandar mensagem e ligar pelo nome. Os contatos não saem do celular.',
      done: people,
      needed: false,
      action: 'Permitir',
      onPress: allowPeople,
    },
    {
      title: 'Bateria sem restrições',
      hint: 'Para o Android não fechar o Jarvis sozinho.',
      done: !!status?.batteryUnrestricted,
      needed: false,
      action: 'Permitir',
      onPress: run(AssistantBridge.openBatterySettings),
    },
    ...(hasVoice
      ? []
      : [
          {
            title: 'Voz em português',
            hint: 'Instale “Português (Brasil)” na conversão de texto em voz do Android.',
            done: false,
            needed: false,
            action: 'Instalar',
            onPress: run(AssistantBridge.openVoiceSettings),
          },
        ]),
  ];
  const needed = steps.filter(step => !step.done && step.needed);
  const useful = steps.filter(step => !step.done && !step.needed);
  const done = steps.filter(step => step.done);
  const running = !!status?.bubbleRunning;
  const summary = !status
    ? unknown
      ? 'Não consegui ver as permissões. Feche o app e abra de novo.'
      : 'Assistente por voz'
    : running && needed.length === 0
      ? 'Ligado. Toque na bolinha e fale.'
      : needed.length === 0
        ? 'Tudo pronto para ligar.'
        : needed.length === 1
          ? 'Falta 1 passo para funcionar.'
          : `Faltam ${needed.length} passos para funcionar.`;

  return (
    <Panel title="Jarvis" summary={summary}>
      <View style={styles.block}>
        <Button
          mode={running ? 'outlined' : 'contained'}
          disabled={!status || (!running && needed.length > 0)}
          onPress={toggleBubble}>
          {running ? 'Desligar a bolinha' : 'Ligar a bolinha'}
        </Button>
        {message}
      </View>
      {needed.length > 0 ? (
        <Text variant="titleSmall">Falta para funcionar</Text>
      ) : null}
      {needed.map(step => (
        <Row key={step.title} step={step} />
      ))}
      {status && useful.length > 0 ? (
        <Text variant="titleSmall">Recomendado</Text>
      ) : null}
      {status ? useful.map(step => <Row key={step.title} step={step} />) : null}
      {done.length > 0 ? (
        <More title={`Já configurado (${done.length})`}>
          {done.map(step => (
            <Row key={step.title} step={step} />
          ))}
        </More>
      ) : null}
    </Panel>
  );
});
