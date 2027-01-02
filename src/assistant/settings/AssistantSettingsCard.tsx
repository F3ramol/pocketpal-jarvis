import React from 'react';
import {StyleSheet, View} from 'react-native';

import {Text} from 'react-native-paper';

import {MemoryPanel} from './MemoryPanel';
import {MorePanel} from './MorePanel';
import {SetupPanel} from './SetupPanel';
import {Hint} from './ui';
import {VoicePanel} from './VoicePanel';
import {WikiPanel} from './WikiPanel';

/** Jarvis, at the top of PocketPal's Settings screen. */
export const AssistantSettingsCard = () => (
  <>
    <SetupPanel />
    <VoicePanel />
    <MemoryPanel />
    <WikiPanel />
    <MorePanel />
    <View style={styles.after}>
      <Text variant="titleMedium">PocketPal</Text>
      <Hint>
        Daqui para baixo é o app de chat. As opções de modelo e de memória
        também valem para o Jarvis.
      </Hint>
    </View>
  </>
);

const styles = StyleSheet.create({
  after: {marginTop: 20, marginBottom: 4, paddingHorizontal: 4},
});
