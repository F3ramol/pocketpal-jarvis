import React, {useCallback, useEffect, useState} from 'react';
import {AppState, PermissionsAndroid, Platform, View} from 'react-native';

import {observer} from 'mobx-react';
import {
  Button,
  Card,
  Divider,
  RadioButton,
  SegmentedButtons,
  Switch,
  Text,
  TextInput,
} from 'react-native-paper';

import {InputSlider} from '../../components/InputSlider';
import type {Voice} from '../../services/tts';
import {asrStore, modelStore, ttsStore} from '../../store';
import {
  ensureMicPermission,
  isMicGranted,
  openMicSettings,
} from '../../utils/asrMicPermission';
import {AssistantBridge, type AssistantStatus} from '../native/AssistantBridge';
import {recipeBook} from '../recipes/recipes';
import {updateRecipes} from '../recipes/update';
import {startNewChat} from '../session/chat';
import {playSample, portugueseVoices} from '../session/voice';

import {jarvisSettings} from './jarvisSettings';

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

interface StepProps {
  done: boolean;
  title: string;
  hint: string;
  action: string;
  onPress: () => void;
}

const Step = ({done, title, hint, action, onPress}: StepProps) => (
  <View style={{gap: 4}}>
    <Text variant="titleSmall">
      {done ? '✓' : '○'} {title}
    </Text>
    {done ? null : (
      <>
        <Text variant="bodySmall">{hint}</Text>
        <Button mode="outlined" onPress={onPress}>
          {action}
        </Button>
      </>
    )}
  </View>
);

interface ToggleProps {
  title: string;
  hint: string;
  value: boolean;
  onChange: (value: boolean) => void;
}

const Toggle = ({title, hint, value, onChange}: ToggleProps) => (
  <View style={{flexDirection: 'row', alignItems: 'center', gap: 12}}>
    <View style={{flex: 1}}>
      <Text variant="titleSmall">{title}</Text>
      <Text variant="bodySmall">{hint}</Text>
    </View>
    <Switch value={value} onValueChange={onChange} accessibilityLabel={title} />
  </View>
);

/** Jarvis setup, embedded in PocketPal's Settings screen. */
export const AssistantSettingsCard = observer(() => {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [mic, setMic] = useState(false);
  const [voices, setVoices] = useState<Voice[] | null>(null);
  const [people, setPeople] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [nextStatus, micGranted] = await Promise.all([
        AssistantBridge.getStatus(),
        isMicGranted(),
      ]);
      setStatus(nextStatus);
      setMic(micGranted);
      if (Platform.OS === 'android') {
        setPeople(
          await PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
          ),
        );
      }
      setVoices(await portugueseVoices(true));
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refresh();
      }
    });
    return () => subscription.remove();
  }, [refresh]);

  const run = (task: () => Promise<unknown>) => async () => {
    setError(null);
    setNotice(null);
    try {
      await task();
    } catch (e) {
      setError(errorText(e));
    }
    await refresh();
  };

  const allowMic = run(async () => {
    if ((await ensureMicPermission()) === 'blocked') {
      await openMicSettings();
    }
  });

  const allowPeople = run(async () => {
    const {READ_CONTACTS, CALL_PHONE} = PermissionsAndroid.PERMISSIONS;
    const answers = await PermissionsAndroid.requestMultiple([
      READ_CONTACTS,
      CALL_PHONE,
    ]);
    if (answers[READ_CONTACTS] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
      await AssistantBridge.openAppDetails();
    }
  });

  const pickVoice = (id: string) =>
    run(async () => {
      jarvisSettings.setVoiceId(id);
      await playSample();
    })();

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

  const models = modelStore.availableModels;
  const chosen = models.find(m => m.id === jarvisSettings.modelId);
  const nextModel = () => {
    const order = [null, ...models.map(m => m.id)];
    const at = order.indexOf(chosen?.id ?? null);
    jarvisSettings.setModelId(order[(at + 1) % order.length] ?? null);
  };

  const canStart = !!status?.overlayPermission && mic;

  return (
    <Card elevation={0} style={{marginBottom: 12}}>
      <Card.Title title="Jarvis" subtitle="Assistente por voz no Android" />
      <Card.Content>
        <View style={{gap: 14}}>
          <Step
            done={mic}
            title="Microfone"
            hint="Para o Jarvis ouvir você."
            action="Permitir microfone"
            onPress={allowMic}
          />
          <Step
            done={!!status?.overlayPermission}
            title="Aparecer sobre outros apps"
            hint="Para o botão flutuante e a ilha de status."
            action="Permitir"
            onPress={run(AssistantBridge.openOverlayPermissionSettings)}
          />
          <Step
            done={!!status?.accessibility}
            title="Acessibilidade (controlar a tela)"
            hint="Ative “Assistente Jarvis”. Se o Android disser “configuração restrita”, abra os detalhes do app, toque em ⋮ e em “Permitir configurações restritas”, e volte aqui."
            action="Abrir acessibilidade"
            onPress={run(AssistantBridge.openAccessibilitySettings)}
          />
          {status && !status.accessibility ? (
            <Button mode="text" onPress={run(AssistantBridge.openAppDetails)}>
              Detalhes do app (configurações restritas)
            </Button>
          ) : null}
          <Step
            done={asrStore.isSelectedTierReady}
            title="Reconhecimento de voz (Whisper)"
            hint="Baixe em “Entrada por voz”, nesta tela. O Small entende melhor português com nomes em inglês; o Base é mais rápido."
            action="Atualizar"
            onPress={refresh}
          />
          <Step
            done={voices?.length !== 0}
            title="Voz pt-BR do Android"
            hint="Instale “Português (Brasil)” na conversão de texto em voz do Android."
            action="Abrir vozes do Android"
            onPress={run(AssistantBridge.openVoiceSettings)}
          />
          <Step
            done={people}
            title="Contatos e ligações"
            hint="Para mandar mensagem e ligar pelo nome. Os contatos não saem do celular."
            action="Permitir"
            onPress={allowPeople}
          />
          <Step
            done={!!status?.batteryUnrestricted}
            title="Bateria sem restrições"
            hint="Evita que o Android feche o Jarvis em segundo plano."
            action="Abrir bateria"
            onPress={run(AssistantBridge.openBatterySettings)}
          />

          <Button
            mode="contained"
            disabled={!canStart && !status?.bubbleRunning}
            onPress={toggleBubble}>
            {status?.bubbleRunning
              ? 'Desligar botão flutuante'
              : 'Ligar botão flutuante'}
          </Button>
          {error ? <Text>{error}</Text> : null}

          <Divider />

          <View style={{gap: 6}}>
            <Text variant="titleSmall">Modelo</Text>
            <Button mode="outlined" onPress={nextModel}>
              {chosen?.name ?? 'O mesmo do PocketPal'}
            </Button>
          </View>
          <View style={{gap: 6}}>
            <Text variant="titleSmall">Voz</Text>
            <SegmentedButtons
              value={jarvisSettings.voiceSource}
              onValueChange={value =>
                jarvisSettings.setVoiceSource(
                  value === 'app' ? 'app' : 'system',
                )
              }
              buttons={[
                {value: 'system', label: 'Android pt-BR'},
                {value: 'app', label: 'Do PocketPal'},
              ]}
            />
            <Text variant="bodySmall">
              A do Android começa a falar mais rápido. A do PocketPal vale se
              for em português (por exemplo, Supertonic).
            </Text>
            {jarvisSettings.voiceSource === 'system' ? (
              <RadioButton.Group
                value={jarvisSettings.voiceId ?? voices?.[0]?.id ?? ''}
                onValueChange={pickVoice}>
                {(voices ?? []).map(voice => (
                  <RadioButton.Item
                    key={voice.id}
                    value={voice.id}
                    label={
                      voice.requiresNetwork
                        ? `${voice.name} (usa internet)`
                        : voice.name
                    }
                  />
                ))}
              </RadioButton.Group>
            ) : (
              <Button mode="outlined" onPress={() => ttsStore.openSetupSheet()}>
                Escolher ou baixar voz
              </Button>
            )}
            <InputSlider
              label="Velocidade da fala"
              labelVariant="titleSmall"
              value={jarvisSettings.speechRate}
              onValueChange={jarvisSettings.setSpeechRate}
              min={0.5}
              max={2}
              step={0.05}
              precision={2}
              unit="x"
            />
            <Button mode="outlined" onPress={run(playSample)}>
              Ouvir
            </Button>
          </View>
          <TextInput
            mode="outlined"
            label="Palavras que ele deve reconhecer"
            placeholder="Obsidian, Home Assistant, Kubernetes"
            defaultValue={jarvisSettings.customWords}
            onChangeText={jarvisSettings.setCustomWords}
          />
          <View style={{gap: 6}}>
            <Text variant="titleSmall">Conversa</Text>
            <Text variant="bodySmall">
              O que você fala fica no chat “Jarvis (voz)”, na lista de
              conversas. Ele lembra das últimas mensagens do dia.
            </Text>
            <Button
              mode="outlined"
              disabled={!jarvisSettings.chatId}
              onPress={run(async () => {
                await startNewChat();
                setNotice('A próxima fala começa uma conversa nova.');
              })}>
              Começar conversa nova
            </Button>
          </View>
          <View style={{gap: 6}}>
            <Text variant="titleSmall">Bloco de notas</Text>
            <Text variant="bodySmall">
              O que ele guarda e consulta em qualquer pedido, uma nota por
              linha. Diga “anota que...” ou escreva aqui. Não guarde senhas.
            </Text>
            <TextInput
              mode="outlined"
              multiline
              value={jarvisSettings.keptNotes}
              onChangeText={jarvisSettings.setKeptNotes}
            />
          </View>
          <View style={{gap: 6}}>
            <Text variant="titleSmall">Tarefas prontas</Text>
            <Text variant="bodySmall">
              {recipeBook()
                .receitas.map(recipe => recipe.descricao)
                .join(', ')}
              .
            </Text>
            <Button
              mode="outlined"
              onPress={run(async () => {
                const newer = await updateRecipes();
                setNotice(
                  newer
                    ? 'Tarefas atualizadas.'
                    : 'Você já tem as tarefas mais novas.',
                );
              })}>
              Buscar tarefas novas
            </Button>
          </View>
          {notice ? <Text>{notice}</Text> : null}
          <Toggle
            title="Deixar tudo carregado"
            hint="Responde mais rápido, mas ocupa memória enquanto o botão estiver ligado."
            value={jarvisSettings.keepLoaded}
            onChange={jarvisSettings.setKeepLoaded}
          />
          <Toggle
            title="Conversa contínua"
            hint="Continua escutando depois de cada resposta."
            value={jarvisSettings.continuous}
            onChange={jarvisSettings.setContinuous}
          />
          {jarvisSettings.lastCost ? (
            <View style={{gap: 6}}>
              <Text variant="titleSmall">Tempo do último pedido</Text>
              <Text variant="bodySmall">{jarvisSettings.lastCost}</Text>
            </View>
          ) : null}
        </View>
      </Card.Content>
    </Card>
  );
});
