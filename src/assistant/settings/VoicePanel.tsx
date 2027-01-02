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
import {tr} from '../core/lang';
import {
  distinctVoices,
  languageVoices,
  playSample,
  speaksLanguage,
  voiceKey,
} from '../session/voice';

import {jarvisSettings} from './jarvisSettings';
import {Block, Hint, Panel, Picker, styles, Toggle, useTask} from './ui';

const tierHint = (tier: AsrTier): string =>
  ({
    base: tr(
      'O mais rápido, mas o que mais erra.',
      'The fastest, but the one that makes the most mistakes.',
    ),
    small: tr(
      'Recomendado: entende bem melhor.',
      'Recommended: understands much better.',
    ),
    'large-turbo': tr(
      'Muito lento na maioria dos celulares.',
      'Very slow on most phones.',
    ),
  })[tier];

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
        ? tr('Falta espaço no celular.', 'Not enough space on the phone.')
        : tr('O download falhou.', 'The download failed.');
  return (
    <View style={styles.row}>
      <View style={styles.grow}>
        <Text variant="bodyMedium">
          {name}
          {inUse ? tr(' · em uso', ' · in use') : ''}
        </Text>
        <Hint>
          {problem ?? tierHint(tier)} {megabytes} MB
        </Hint>
      </View>
      {state === 'ready' ? (
        <>
          {inUse ? null : (
            <Button
              compact
              mode="outlined"
              accessibilityLabel={tr(`Usar ${name}`, `Use ${name}`)}
              onPress={() => asrStore.selectTier(tier)}>
              {tr('Usar', 'Use')}
            </Button>
          )}
          <Button
            compact
            mode="text"
            accessibilityLabel={tr(`Apagar ${name}`, `Delete ${name}`)}
            onPress={() => asrStore.deleteModel(tier)}>
            {tr('Apagar', 'Delete')}
          </Button>
        </>
      ) : (
        <Button
          compact
          mode="outlined"
          disabled={state === 'downloading'}
          accessibilityLabel={tr(`Baixar ${name}`, `Download ${name}`)}
          onPress={() => asrStore.downloadModel(tier)}>
          {state === 'downloading'
            ? `${Math.round(asrStore.downloadProgress[tier] * 100)}%`
            : tr('Baixar', 'Download')}
        </Button>
      )}
    </View>
  );
});

const speed = (rate: number) =>
  tr(`${String(rate).replace('.', ',')}x`, `${rate}x`);

/** The voice it answers with, and how fast: the simple tab. */
export const VoicePanel = observer(() => {
  const [voices, setVoices] = useState<Voice[]>([]);
  const {run, message} = useTask();
  const language = jarvisSettings.language;
  useEffect(() => {
    languageVoices(true)
      .then(found => setVoices(distinctVoices(found)))
      .catch(() => setVoices([]));
  }, [language]);

  const fromApp = jarvisSettings.voiceSource === 'app';
  const appVoice = ttsStore.currentVoice;
  const appVoiceFits = !!appVoice && speaksLanguage(appVoice);
  const chosen =
    voices.find(
      voice =>
        jarvisSettings.voiceId !== null &&
        voiceKey(voice.id) === voiceKey(jarvisSettings.voiceId),
    ) ?? voices[0];
  const label = (voice: Voice) =>
    voice.requiresNetwork
      ? tr(`${voice.name} (usa internet)`, `${voice.name} (uses internet)`)
      : voice.name;

  return (
    <Panel
      title={tr('Voz', 'Voice')}
      summary={tr(
        `${fromApp ? 'Voz baixada' : 'Voz do celular'}, ${speed(jarvisSettings.speechRate)}`,
        `${fromApp ? 'Downloaded voice' : 'Phone voice'}, ${speed(jarvisSettings.speechRate)}`,
      )}
      collapsible>
      <Block title={tr('De onde vem a voz', 'Where the voice comes from')}>
        <SegmentedButtons
          value={jarvisSettings.voiceSource}
          onValueChange={value =>
            jarvisSettings.setVoiceSource(value === 'app' ? 'app' : 'system')
          }
          buttons={[
            {value: 'system', label: tr('Do celular', 'Phone')},
            {value: 'app', label: tr('Baixada', 'Downloaded')},
          ]}
        />
        <Hint>
          {fromApp
            ? tr(
                'Vozes baixadas no app, mais naturais. Demoram mais para começar a falar.',
                'Voices downloaded in the app, more natural. They take longer to start talking.',
              )
            : tr(
                'Vozes do próprio Android. Começam a falar mais rápido.',
                'Android’s own voices. They start talking faster.',
              )}
        </Hint>
        {fromApp ? (
          <>
            {appVoiceFits ? null : (
              <Hint>
                {tr(
                  'Nenhuma voz baixada neste idioma: por enquanto ele usa a do Android. A Supertonic fala português e inglês.',
                  'No downloaded voice in this language: for now it uses Android’s. Supertonic speaks English and Portuguese.',
                )}
              </Hint>
            )}
            <Button mode="outlined" onPress={() => ttsStore.openSetupSheet()}>
              {appVoiceFits
                ? tr(`${appVoice.name} · trocar`, `${appVoice.name} · change`)
                : tr('Escolher uma voz', 'Choose a voice')}
            </Button>
          </>
        ) : voices.length === 0 ? (
          <Hint>
            {tr(
              'O Android não tem voz em português. Instale “Português (Brasil)” em Configurações › Acessibilidade › Conversão de texto em voz.',
              'Android has no English voice. Install “English (United States)” in Settings › Accessibility › Text-to-speech.',
            )}
          </Hint>
        ) : (
          <Picker
            title={tr('Voz', 'Voice')}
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
      </Block>
      <InputSlider
        label={tr('Velocidade', 'Speed')}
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
        {tr('Ouvir um exemplo', 'Hear a sample')}
      </Button>
      {message}
    </Panel>
  );
});

/** How it hears, and when it talks: the advanced tab. */
export const HearingPanel = observer(() => {
  const l10n = useContext(L10nContext);
  return (
    <Panel
      title={tr('Ouvir', 'Hearing')}
      summary={
        asrStore.isSelectedTierReady
          ? tr(
              `Ouve com ${asrTierLabel(asrStore.selectedTier, l10n)}`,
              `Hears with ${asrTierLabel(asrStore.selectedTier, l10n)}`,
            )
          : tr(
              'Falta baixar o reconhecimento de voz',
              'Speech recognition not downloaded yet',
            )
      }
      collapsible>
      <Block
        title={tr('Reconhecimento de voz', 'Speech recognition')}
        hint={tr(
          'Transforma sua fala em texto sem internet. Só um fica em uso; pode apagar os outros.',
          'Turns your speech into text without internet. Only one is in use; you can delete the others.',
        )}>
        {ASR_TIER_ORDER.map(tier => (
          <TierRow key={tier} tier={tier} />
        ))}
      </Block>
      <Block
        title={tr('Palavras difíceis', 'Hard words')}
        hint={tr(
          'Nomes de apps e pessoas que ele costuma errar, separados por vírgula.',
          'Names of apps and people it often gets wrong, separated by commas.',
        )}>
        <TextInput
          mode="outlined"
          accessibilityLabel={tr('Palavras difíceis', 'Hard words')}
          placeholder="Obsidian, Home Assistant, Kubernetes"
          defaultValue={jarvisSettings.customWords}
          onChangeText={jarvisSettings.setCustomWords}
        />
      </Block>
      <Toggle
        title={tr('Falar enquanto trabalha', 'Talk while working')}
        hint={tr(
          'Fala o que o modelo diz enquanto trabalha, sem parar o trabalho. Desligado, só a resposta final é falada.',
          'Says what the model writes while it works, without stopping the work. Off, only the final answer is spoken.',
        )}
        value={jarvisSettings.narrates}
        onChange={jarvisSettings.setNarrates}
      />
      <Toggle
        title={tr('Continuar escutando', 'Keep listening')}
        hint={tr(
          'Depois de cada resposta ele já ouve de novo, sem tocar na bolinha.',
          'After each answer it listens again, without tapping the bubble.',
        )}
        value={jarvisSettings.continuous}
        onChange={jarvisSettings.setContinuous}
      />
    </Panel>
  );
});
