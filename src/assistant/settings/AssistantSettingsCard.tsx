import React from 'react';
import {Linking, StyleSheet, View} from 'react-native';

import {observer} from 'mobx-react';
import {Button, Text} from 'react-native-paper';

import {APP_FULL_NAME, APP_NAME, REPO_URL, tr} from '../core/lang';

import {jarvisSettings} from './jarvisSettings';
import {switchLanguage} from './language';
import {HearingPanel, VoicePanel} from './VoicePanel';
import {MemoryPanel, ModelPanel} from './MemoryPanel';
import {MorePanel} from './MorePanel';
import {SetupPanel} from './SetupPanel';
import {Block, Hint, Panel, Tabs, styles as ui} from './ui';
import {WikiPanel} from './WikiPanel';

export const POCKETPAL_URL = 'https://github.com/a-ghorbani/pocketpal-ai';

const LanguagePanel = observer(() => (
  <Panel
    title={tr('Idioma', 'Language')}
    summary={jarvisSettings.language === 'en' ? 'English' : 'Português'}>
    <Tabs
      options={[
        {id: 'pt', label: 'Português'},
        {id: 'en', label: 'English'},
      ]}
      value={jarvisSettings.language}
      onChange={switchLanguage}
    />
    <Hint>
      {tr(
        'Vale para as telas, para a voz e para o que ele entende.',
        'It applies to the screens, the voice and what it understands.',
      )}
    </Hint>
  </Panel>
));

const AboutPanel = () => (
  <Panel
    title={tr('Sobre', 'About')}
    summary={`${APP_NAME} · ${APP_FULL_NAME}`}
    collapsible>
    <Hint>
      {tr(
        `O ${APP_NAME} é baseado no PocketPal AI, um app de código aberto que roda modelos de IA no celular. A ele foram somados a bolinha de voz, o controle da tela, a Wikipédia offline e este início guiado.`,
        `${APP_NAME} is based on PocketPal AI, an open-source app that runs AI models on the phone. On top of it come the voice bubble, screen control, offline Wikipedia and this guided start.`,
      )}
    </Hint>
    <Block title="PocketPal AI">
      <Button
        compact
        mode="text"
        icon="github"
        style={ui.start}
        onPress={() => Linking.openURL(POCKETPAL_URL)}>
        github.com/a-ghorbani/pocketpal-ai
      </Button>
    </Block>
    <Block title={APP_NAME}>
      <Button
        compact
        mode="text"
        icon="github"
        style={ui.start}
        onPress={() => Linking.openURL(REPO_URL)}>
        github.com/F3ramol/pocketpal-jarvis
      </Button>
    </Block>
    <Hint>
      {tr(
        'A leitura da Wikipédia usa a libkiwix (licença GPLv3). As Wikipédias vêm da Kiwix e do projeto Wikimedia (CC BY-SA).',
        'Wikipedia reading uses libkiwix (GPLv3 license). The Wikipedias come from Kiwix and the Wikimedia project (CC BY-SA).',
      )}
    </Hint>
    <Button
      compact
      mode="text"
      style={ui.start}
      onPress={() => jarvisSettings.redoSetup()}>
      {tr('Ver o início guiado de novo', 'See the guided start again')}
    </Button>
  </Panel>
);

/** The top of Settings: simple things first, the rest in Advanced. */
export const AssistantSettingsCard = observer(() => {
  const advanced = jarvisSettings.settingsTab === 'advanced';
  return (
    <>
      <View style={styles.tabs}>
        <Tabs
          options={[
            {id: 'simple', label: tr('Simples', 'Simple')},
            {id: 'advanced', label: tr('Avançado', 'Advanced')},
          ]}
          value={jarvisSettings.settingsTab}
          onChange={jarvisSettings.setSettingsTab}
        />
      </View>
      {advanced ? (
        <>
          <HearingPanel />
          <MemoryPanel />
          <MorePanel />
          <AboutPanel />
          <View style={styles.after}>
            <Text variant="titleMedium">
              {tr('Opções do chat e do modelo', 'Chat and model options')}
            </Text>
            <Hint>
              {tr(
                'Daqui para baixo vêm do PocketPal. As de modelo e de memória também valem para o assistente.',
                'From here down they come from PocketPal. The model and memory ones also apply to the assistant.',
              )}
            </Hint>
          </View>
        </>
      ) : (
        <>
          <SetupPanel />
          <LanguagePanel />
          <ModelPanel />
          <VoicePanel />
          <WikiPanel />
        </>
      )}
    </>
  );
});

const styles = StyleSheet.create({
  tabs: {marginBottom: 12},
  after: {marginTop: 20, marginBottom: 4, paddingHorizontal: 4},
});
