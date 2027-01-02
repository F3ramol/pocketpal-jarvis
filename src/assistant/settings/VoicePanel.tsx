import React, {useContext, useEffect, useState} from 'react';
import {View} from 'react-native';

import {observer} from 'mobx-react';
import {Button, SegmentedButtons, Text, TextInput} from 'react-native-paper';

import {InputSlider} from '../../components/InputSlider';
import {
  ASR_INSUFFICIENT_STORAGE,
  ASR_TIER_ORDER,
  ASR_TIERS,
  type AsrTier,
} from '../../services/asr';
import type {Voice} from '../../services/tts';
import {asrStore, ttsStore} from '../../store';
import {L10nContext} from '../../utils';
import {asrTierLabel} from '../../utils/asrTierLabel';
import {
  distinctVoices,
  playSample,
  portugueseVoices,
  speaksPortuguese,
  voiceKey,
} from '../session/voice';

import {jarvisSettings} from './jarvisSettings';
import {Block, Hint, Panel, Picker, styles, Toggle, useTask} from './ui';

const TIER_HINT: Record<AsrTier, string> = {
  base: 'O mais rápido, mas o que mais erra em português.',
  small: 'Recomendado para o Jarvis: entende bem melhor.',
  'large-turbo': 'Muito lento na maioria dos celulares.',
};

const TierRow = observer(({tier}: {tier: AsrTier}) => {
  const l10n = useContext(L10nContext);
  const name = asrTierLabel(tier, l10n);
  const state = asrStore.downloadStates[tier];
  const inUse = state === 'ready' && asrStore.selectedTier === tier;
  const megabytes = Math.round(ASR_TIERS[tier].estimatedBytes / 1024 / 1024);
  const problem =
    state !== 'error'
      ? null
      : asrStore.downloadError[tier] === ASR_INSUFFICIENT_STORAGE
        ? 'Falta espaço no celular.'
        : 'O download falhou.';
  return (
    <View style={styles.row}>
      <View style={styles.grow}>
        <Text variant="bodyMedium">
          {name}
          {inUse ? ' · em uso' : ''}
        </Text>
        <Hint>
          {problem ?? TIER_HINT[tier]} {megabytes} MB
        </Hint>
      </View>
      {state === 'ready' ? (
        <>
          {inUse ? null : (
            <Button
              compact
              mode="outlined"
              accessibilityLabel={`Usar ${name}`}
              onPress={() => asrStore.selectTier(tier)}>
              Usar
            </Button>
          )}
          <Button
            compact
            mode="text"
            accessibilityLabel={`Apagar ${name}`}
            onPress={() => asrStore.deleteModel(tier)}>
            Apagar
          </Button>
        </>
      ) : (
        <Button
          compact
          mode="outlined"
          disabled={state === 'downloading'}
          accessibilityLabel={`Baixar ${name}`}
          onPress={() => asrStore.downloadModel(tier)}>
          {state === 'downloading'
            ? `${Math.round(asrStore.downloadProgress[tier] * 100)}%`
            : 'Baixar'}
        </Button>
      )}
    </View>
  );
});

/** How Jarvis hears and how it sounds. */
export const VoicePanel = observer(() => {
  const l10n = useContext(L10nContext);
  const [voices, setVoices] = useState<Voice[]>([]);
  const {run, message} = useTask();
  useEffect(() => {
    portugueseVoices()
      .then(found => setVoices(distinctVoices(found)))
      .catch(() => {});
  }, []);

  const fromApp = jarvisSettings.voiceSource === 'app';
  const appVoice = ttsStore.currentVoice;
  const appVoiceFits = !!appVoice && speaksPortuguese(appVoice);
  const chosen =
    voices.find(
      voice =>
        jarvisSettings.voiceId !== null &&
        voiceKey(voice.id) === voiceKey(jarvisSettings.voiceId),
    ) ?? voices[0];
  const label = (voice: Voice) =>
    voice.requiresNetwork ? `${voice.name} (usa internet)` : voice.name;
  const summary = [
    asrStore.isSelectedTierReady
      ? `Ouve com ${asrTierLabel(asrStore.selectedTier, l10n)}`
      : 'Falta baixar o reconhecimento de voz',
    `fala a ${String(jarvisSettings.speechRate).replace('.', ',')}x`,
  ].join(', ');

  return (
    <Panel title="Ouvir e falar" summary={summary} collapsible>
      <Block
        title="Como ele entende você"
        hint="Funciona sem internet. Só um fica em uso; pode apagar os outros.">
        {ASR_TIER_ORDER.map(tier => (
          <TierRow key={tier} tier={tier} />
        ))}
      </Block>
      <Block
        title="Palavras difíceis"
        hint="Nomes de apps e pessoas que ele costuma errar, separados por vírgula.">
        <TextInput
          mode="outlined"
          accessibilityLabel="Palavras difíceis"
          placeholder="Obsidian, Home Assistant, Kubernetes"
          defaultValue={jarvisSettings.customWords}
          onChangeText={jarvisSettings.setCustomWords}
        />
      </Block>
      <Block title="A voz dele">
        <SegmentedButtons
          value={jarvisSettings.voiceSource}
          onValueChange={value =>
            jarvisSettings.setVoiceSource(value === 'app' ? 'app' : 'system')
          }
          buttons={[
            {value: 'system', label: 'Do celular'},
            {value: 'app', label: 'Baixada'},
          ]}
        />
        <Hint>
          {fromApp
            ? 'Vozes baixadas no PocketPal. Demoram mais para começar a falar.'
            : 'Vozes do próprio Android. Começam a falar mais rápido.'}
        </Hint>
        {fromApp ? (
          <>
            {appVoiceFits ? null : (
              <Hint>
                Nenhuma voz em português escolhida: por enquanto ele usa a do
                Android. A Supertonic fala português.
              </Hint>
            )}
            <Button mode="outlined" onPress={() => ttsStore.openSetupSheet()}>
              {appVoiceFits ? `${appVoice.name} · trocar` : 'Escolher uma voz'}
            </Button>
          </>
        ) : (
          <Picker
            title="Voz"
            options={voices.map(voice => ({id: voice.id, label: label(voice)}))}
            value={chosen?.id ?? ''}
            onChange={id =>
              run(async () => {
                jarvisSettings.setVoiceId(id);
                await playSample();
              })()
            }
          />
        )}
        <InputSlider
          label="Velocidade"
          labelVariant="titleSmall"
          value={jarvisSettings.speechRate}
          onValueChange={jarvisSettings.setSpeechRate}
          min={0.5}
          max={2}
          step={0.05}
          precision={2}
          unit="x"
        />
        <Button mode="outlined" icon="play" onPress={run(playSample)}>
          Ouvir um exemplo
        </Button>
        {message}
      </Block>
      <Toggle
        title="Falar enquanto trabalha"
        hint="Fala o que o modelo diz enquanto trabalha, sem parar o trabalho. Desligado, só a resposta final é falada."
        value={jarvisSettings.narrates}
        onChange={jarvisSettings.setNarrates}
      />
    </Panel>
  );
});
