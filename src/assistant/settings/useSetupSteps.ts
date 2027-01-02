import {useCallback, useEffect, useState} from 'react';
import {AppState, PermissionsAndroid, Platform} from 'react-native';

import type {AsrTier} from '../../services/asr';
import {asrStore, modelStore} from '../../store';
import {
  ensureMicPermission,
  isMicGranted,
  openMicSettings,
} from '../../utils/asrMicPermission';
import {tr} from '../core/lang';
import {AssistantBridge, type AssistantStatus} from '../native/AssistantBridge';
import {languageVoices} from '../session/voice';

import {useTask} from './ui';

export interface Step {
  key: string;
  title: string;
  /** What is missing, in one line. */
  hint: string;
  /** Why it is asked and what it does not do, for people who do not trust apps. */
  why: string;
  done: boolean;
  /** Without it a tap on the bubble could only end in an error. */
  needed: boolean;
  action: string;
  onPress: () => void;
  extra?: {action: string; onPress: () => void};
}

/**
 * Everything the assistant needs from the phone, what is still missing, and
 * why each thing is asked. Shared by the first-start guide and Settings.
 */
export const useSetupSteps = (options: {onModels: () => void}) => {
  const {onModels} = options;
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [unknown, setUnknown] = useState(false);
  const [mic, setMic] = useState(false);
  const [notifications, setNotifications] = useState(true);
  const [hasVoice, setHasVoice] = useState(true);

  const refresh = useCallback(async () => {
    const needsNotificationAsk =
      Platform.OS === 'android' && Number(Platform.Version) >= 33;
    const [nextStatus, micGranted, voices, notify] = await Promise.all([
      AssistantBridge.getStatus().catch(() => null),
      // One check that fails must not hide what the others found.
      isMicGranted().catch(() => false),
      languageVoices(true).catch(() => null),
      needsNotificationAsk
        ? PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          ).catch(() => true)
        : Promise.resolve(true),
    ]);
    setStatus(nextStatus);
    setUnknown(nextStatus === null);
    setMic(micGranted);
    setNotifications(notify);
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

  const askNotifications = async () => {
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
    }
  };

  const running = !!status?.bubbleRunning;
  const toggleBubble = run(async () => {
    if (running) {
      await AssistantBridge.stopFloatingButton();
      return;
    }
    // Without it the island still works; only the notification is hidden.
    await askNotifications();
    await AssistantBridge.startFloatingButton();
  });

  const hearing = asrStore.isSelectedTierReady;
  const downloading = Object.entries(asrStore.downloadStates).find(
    ([, state]) => state === 'downloading',
  )?.[0] as AsrTier | undefined;
  const steps: Step[] = [
    {
      key: 'mic',
      title: tr('Microfone', 'Microphone'),
      hint: tr('Para ouvir você.', 'To hear you.'),
      why: tr(
        'Ele só ouve depois que você toca na bolinha, e para quando você para de falar. A fala vira texto dentro do celular: nada é gravado nem enviado para a internet.',
        'It only listens after you tap the bubble, and stops when you stop talking. Your speech becomes text inside the phone: nothing is recorded or sent to the internet.',
      ),
      done: mic,
      needed: true,
      action: tr('Permitir', 'Allow'),
      onPress: allowMic,
    },
    {
      key: 'overlay',
      title: tr('Aparecer sobre outros apps', 'Display over other apps'),
      hint: tr(
        'Para mostrar a bolinha e a ilha.',
        'To show the bubble and the island.',
      ),
      why: tr(
        'Serve só para desenhar a bolinha e a ilha por cima dos outros apps. Não dá acesso a nada do que está dentro deles.',
        'It only draws the bubble and the island on top of other apps. It gives no access to anything inside them.',
      ),
      done: !!status?.overlayPermission,
      needed: true,
      action: tr('Permitir', 'Allow'),
      onPress: run(AssistantBridge.openOverlayPermissionSettings),
    },
    {
      key: 'model',
      title: tr('Modelo de IA', 'AI model'),
      hint: tr(
        'É quem pensa. Baixe um no início ou na tela Modelos.',
        'It does the thinking. Download one at the start or in Models.',
      ),
      why: tr(
        'O modelo roda inteiro no celular. Suas perguntas não vão para nenhum servidor.',
        'The model runs entirely on the phone. Your questions do not go to any server.',
      ),
      done: modelStore.availableModels.length > 0,
      needed: true,
      action: tr('Ir para Modelos', 'Go to Models'),
      onPress: onModels,
    },
    ...(hearing
      ? []
      : [
          {
            key: 'asr',
            title: tr('Reconhecimento de voz', 'Speech recognition'),
            hint: downloading
              ? tr('Baixando: ', 'Downloading: ') +
                `${Math.round(asrStore.downloadProgress[downloading] * 100)}%.`
              : asrStore.downloadStates.small === 'error'
                ? tr(
                    'O download falhou. Confira a internet e o espaço livre.',
                    'The download failed. Check the internet and the free space.',
                  )
                : tr(
                    'Transforma sua fala em texto, sem internet.',
                    'Turns your speech into text, without internet.',
                  ),
            why: tr(
              'É o Whisper, da OpenAI, rodando no celular. Depois de baixado, funciona sem internet.',
              'It is OpenAI’s Whisper, running on the phone. Once downloaded, it works without internet.',
            ),
            done: false,
            needed: true,
            action: downloading
              ? tr('Aguarde', 'Please wait')
              : tr('Baixar (Small)', 'Download (Small)'),
            // Better than Base at Portuguese with names in English.
            onPress: run(() => asrStore.downloadModel('small')),
          },
        ]),
    {
      key: 'accessibility',
      title: tr(
        'Controlar a tela (acessibilidade)',
        'Control the screen (accessibility)',
      ),
      hint: tr(
        'Também deixa a bolinha aparecer na tela de bloqueio. Ative o assistente na lista. Se aparecer “configuração restrita”: toque em Desbloquear, depois em ⋮ e em “Permitir configurações restritas”, e tente de novo.',
        'Also lets the bubble show on the lock screen. Turn the assistant on in the list. If you see “restricted setting”: tap Unlock, then ⋮ and “Allow restricted settings”, and try again.',
      ),
      why: tr(
        'Para ler a tela e tocar nos botões quando você pede, como “abre o YouTube e procura gatos”. Ele só lê a tela durante um pedido seu, nunca lê nem escreve em campos de senha, e pergunta antes de enviar, pagar ou apagar. Nada do que ele vê sai do celular. Sem isso, ele ainda conversa e pesquisa.',
        'To read the screen and tap buttons when you ask, like “open YouTube and search for cats”. It only reads the screen during a request of yours, never reads or types into password fields, and asks before sending, paying or deleting. Nothing it sees leaves the phone. Without it, it still talks and searches.',
      ),
      done: !!status?.accessibility,
      needed: false,
      action: tr('Ativar', 'Turn on'),
      onPress: run(AssistantBridge.openAccessibilitySettings),
      extra: {
        action: tr('Desbloquear', 'Unlock'),
        onPress: run(AssistantBridge.openAppDetails),
      },
    },
    {
      key: 'battery',
      title: tr('Bateria sem restrições', 'Unrestricted battery'),
      hint: tr(
        'Para o Android não fechar o assistente sozinho.',
        'So Android does not close the assistant by itself.',
      ),
      why: tr(
        'Sem isso, o Android pode fechar a bolinha quando a tela apaga. Não muda nada no resto do celular.',
        'Without it, Android may close the bubble when the screen turns off. It changes nothing else on the phone.',
      ),
      done: !!status?.batteryUnrestricted,
      needed: false,
      action: tr('Permitir', 'Allow'),
      onPress: run(AssistantBridge.openBatterySettings),
    },
    {
      key: 'notifications',
      title: tr('Notificações', 'Notifications'),
      hint: tr(
        'Mostra que a bolinha está ligada e o andamento dos downloads.',
        'Shows that the bubble is on and how downloads are going.',
      ),
      why: tr(
        'O Android exige um aviso fixo enquanto a bolinha está ligada. Também mostra o download da Wikipédia. Não há propaganda.',
        'Android requires a fixed notice while the bubble is on. It also shows the Wikipedia download. There are no ads.',
      ),
      done: notifications,
      needed: false,
      action: tr('Permitir', 'Allow'),
      onPress: run(askNotifications),
    },
    ...(hasVoice
      ? []
      : [
          {
            key: 'voice',
            title: tr('Voz em português', 'English voice'),
            hint: tr(
              'Instale “Português (Brasil)” na conversão de texto em voz do Android.',
              'Install “English (United States)” in Android’s text-to-speech.',
            ),
            why: tr(
              'É a voz com que ele responde. A do Android fala sem internet.',
              'It is the voice it answers with. Android’s voice works without internet.',
            ),
            done: false,
            needed: false,
            action: tr('Instalar', 'Install'),
            onPress: run(AssistantBridge.openVoiceSettings),
          },
        ]),
  ];
  const needed = steps.filter(step => !step.done && step.needed);
  return {
    steps,
    needed,
    status,
    unknown,
    running,
    toggleBubble,
    message,
    refresh,
  };
};
