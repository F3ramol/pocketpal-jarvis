import React, {useCallback, useState, type ReactNode} from 'react';
import {StyleSheet, View} from 'react-native';

import {
  Button,
  Card,
  Icon,
  RadioButton,
  Switch,
  Text,
  TouchableRipple,
} from 'react-native-paper';

import {useTheme} from '../../hooks';

/** Everything on the Jarvis cards is built from these few pieces. */

export const styles = StyleSheet.create({
  card: {marginVertical: 8, borderRadius: 12},
  body: {gap: 18},
  block: {gap: 6},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12},
  grow: {flex: 1},
  arrow: {marginRight: 16},
  start: {alignSelf: 'flex-start'},
});

/** A pale line under a title or a control. */
export const Hint = ({children}: {children: ReactNode}) => {
  const theme = useTheme();
  return (
    <Text variant="bodySmall" style={{color: theme.colors.onSurfaceVariant}}>
      {children}
    </Text>
  );
};

const Up = ({size}: {size: number}) => <Icon size={size} source="chevron-up" />;
const Down = ({size}: {size: number}) => (
  <Icon size={size} source="chevron-down" />
);

interface PanelProps {
  title: string;
  /** What is chosen now, so that most visits need not open the card. */
  summary?: string;
  /** Closed at first when given; otherwise it is always open. */
  collapsible?: boolean;
  children: ReactNode;
}

export const Panel = ({
  title,
  summary,
  collapsible = false,
  children,
}: PanelProps) => {
  const theme = useTheme();
  const [open, setOpen] = useState(!collapsible);
  const heading = (
    <Card.Title
      title={title}
      titleVariant="titleMedium"
      subtitle={summary}
      subtitleNumberOfLines={2}
      right={!collapsible ? undefined : open ? Up : Down}
      rightStyle={styles.arrow}
    />
  );
  return (
    <Card
      elevation={0}
      style={[styles.card, {backgroundColor: theme.colors.background}]}>
      {collapsible ? (
        <TouchableRipple
          accessibilityRole="button"
          accessibilityLabel={`${title}. ${summary ?? ''}`}
          accessibilityState={{expanded: open}}
          onPress={() => setOpen(!open)}>
          {heading}
        </TouchableRipple>
      ) : (
        heading
      )}
      {open ? (
        <Card.Content>
          <View style={styles.body}>{children}</View>
        </Card.Content>
      ) : null}
    </Card>
  );
};

interface BlockProps {
  title: string;
  hint?: string;
  children?: ReactNode;
}

export const Block = ({title, hint, children}: BlockProps) => (
  <View style={styles.block}>
    <Text variant="titleSmall">{title}</Text>
    {hint ? <Hint>{hint}</Hint> : null}
    {children}
  </View>
);

interface ToggleProps {
  title: string;
  hint: string;
  value: boolean;
  onChange: (value: boolean) => void;
}

export const Toggle = ({title, hint, value, onChange}: ToggleProps) => (
  <View style={styles.row}>
    <View style={styles.grow}>
      <Text variant="titleSmall">{title}</Text>
      <Hint>{hint}</Hint>
    </View>
    <Switch value={value} onValueChange={onChange} accessibilityLabel={title} />
  </View>
);

export interface Option {
  id: string;
  label: string;
}

interface PickerProps {
  /** Read aloud by TalkBack before the current value. */
  title: string;
  options: Option[];
  value: string;
  onChange: (id: string) => void;
}

/** Shows the current choice; a tap opens the whole list right below it. */
export const Picker = ({title, options, value, onChange}: PickerProps) => {
  const [open, setOpen] = useState(false);
  const current = options.find(option => option.id === value) ?? options[0];
  if (!current) {
    return null;
  }
  return (
    <View>
      <Button
        mode="outlined"
        icon={open ? 'chevron-up' : 'chevron-down'}
        accessibilityLabel={`${title}: ${current.label}. Trocar`}
        onPress={() => setOpen(!open)}>
        {current.label}
      </Button>
      {open ? (
        <RadioButton.Group
          value={current.id}
          onValueChange={id => {
            setOpen(false);
            onChange(id);
          }}>
          {options.map(option => (
            <RadioButton.Item
              key={option.id}
              value={option.id}
              label={option.label}
            />
          ))}
        </RadioButton.Group>
      ) : null}
    </View>
  );
};

/** A small "more" line that opens what is seldom needed. */
export const More = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.body}>
      <TouchableRipple
        accessibilityRole="button"
        accessibilityState={{expanded: open}}
        onPress={() => setOpen(!open)}>
        <Text variant="titleSmall">
          {open ? '▾' : '▸'} {title}
        </Text>
      </TouchableRipple>
      {open ? children : null}
    </View>
  );
};

/**
 * Runs what a button does and says how it went next to that button, not at the
 * other end of the page.
 */
export const useTask = (after?: () => Promise<unknown>) => {
  const theme = useTheme();
  const [result, setResult] = useState<{text: string; bad: boolean} | null>(
    null,
  );
  const run = useCallback(
    (task: () => Promise<string | void | unknown>) => async () => {
      setResult(null);
      try {
        const said = await task();
        if (typeof said === 'string') {
          setResult({text: said, bad: false});
        }
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        setResult({text, bad: true});
      }
      await after?.();
    },
    [after],
  );
  const message = result ? (
    <Text
      accessibilityLiveRegion="polite"
      style={{color: result.bad ? theme.colors.error : theme.colors.primary}}>
      {result.text}
    </Text>
  ) : null;
  return {run, message};
};
