import React from 'react';
import {View} from 'react-native';

import {useNavigation, type NavigationProp} from '@react-navigation/native';
import {observer} from 'mobx-react';
import {Button, Text} from 'react-native-paper';

import {ROUTES} from '../../utils/navigationConstants';
import {APP_NAME, tr} from '../core/lang';

import {GlowButton, Hint, More, Panel, styles} from './ui';
import {useSetupSteps, type Step} from './useSetupSteps';

/** One permission or download: what it is, why, and the button for it. */
export const StepRow = ({step, showWhy}: {step: Step; showWhy?: boolean}) => (
  <View style={styles.block}>
    <Text variant="titleSmall">
      {step.done ? '✓' : '○'} {step.title}
    </Text>
    {step.done ? null : <Hint>{step.hint}</Hint>}
    {showWhy ? (
      <Hint>{step.why}</Hint>
    ) : (
      <More title={tr('Por que isso?', 'Why this?')}>
        <Hint>{step.why}</Hint>
      </More>
    )}
    <View style={styles.row}>
      <Button
        compact
        mode={step.done ? 'text' : 'outlined'}
        accessibilityLabel={`${step.title}: ${
          step.done ? tr('Rever', 'Review') : step.action
        }`}
        onPress={step.onPress}>
        {step.done ? tr('Rever', 'Review') : step.action}
      </Button>
      {!step.done && step.extra ? (
        <Button compact mode="text" onPress={step.extra.onPress}>
          {step.extra.action}
        </Button>
      ) : null}
    </View>
  </View>
);

/** Turns the assistant on, and shows only what still stands in the way. */
export const SetupPanel = observer(() => {
  const navigation = useNavigation<NavigationProp<Record<string, undefined>>>();
  const {steps, needed, status, unknown, running, toggleBubble, message} =
    useSetupSteps({onModels: () => navigation.navigate(ROUTES.MODELS)});
  const useful = steps.filter(step => !step.done && !step.needed);
  const done = steps.filter(step => step.done);
  const summary = !status
    ? unknown
      ? tr(
          'Não consegui ver as permissões. Feche o app e abra de novo.',
          'I could not check the permissions. Close the app and open it again.',
        )
      : tr('Assistente por voz', 'Voice assistant')
    : running && needed.length === 0
      ? tr('Ligado. Toque na bolinha e fale.', 'On. Tap the bubble and talk.')
      : needed.length === 0
        ? tr('Tudo pronto para ligar.', 'Ready to turn on.')
        : needed.length === 1
          ? tr('Falta 1 passo para funcionar.', '1 step left to work.')
          : tr(
              `Faltam ${needed.length} passos para funcionar.`,
              `${needed.length} steps left to work.`,
            );

  return (
    <Panel title={APP_NAME} summary={summary}>
      <View style={styles.block}>
        {running ? (
          <Button mode="outlined" onPress={toggleBubble}>
            {tr('Desligar a bolinha', 'Turn the bubble off')}
          </Button>
        ) : (
          <GlowButton
            label={tr('Ligar a bolinha', 'Turn the bubble on')}
            disabled={!status || needed.length > 0}
            onPress={toggleBubble}
          />
        )}
        {message}
      </View>
      {needed.length > 0 ? (
        <Text variant="titleSmall">
          {tr('Falta para funcionar', 'Needed to work')}
        </Text>
      ) : null}
      {needed.map(step => (
        <StepRow key={step.key} step={step} />
      ))}
      {status && useful.length > 0 ? (
        <Text variant="titleSmall">{tr('Recomendado', 'Recommended')}</Text>
      ) : null}
      {status
        ? useful.map(step => <StepRow key={step.key} step={step} />)
        : null}
      {done.length > 0 ? (
        <More
          title={tr(
            `Já configurado (${done.length})`,
            `Already set up (${done.length})`,
          )}>
          {done.map(step => (
            <StepRow key={step.key} step={step} />
          ))}
        </More>
      ) : null}
    </Panel>
  );
});
