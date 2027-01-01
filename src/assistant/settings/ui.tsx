import React, {useCallback, useState, type ReactNode} from 'react';
import {StyleSheet, View} from 'react-native';

import {
  Button,
  Card,
  Icon,
  MD3DarkTheme,
  RadioButton,
  Switch,
  Text,
  ThemeProvider,
  TouchableRipple,
} from 'react-native-paper';

/** Everything on the Jarvis cards is built from these few pieces. */

/** Black and white only, whatever the rest of the app uses. */
export const mono = {
  card: '#0A0A0A',
  line: '#262626',
  text: '#FFFFFF',
  soft: '#8C8C8C',
  bad: '#FF6B6B',
};

/** Buttons, switches, fields and lists inside the cards follow this. */
const monoTheme = {
  ...MD3DarkTheme,
  roundness: 5,
  colors: {
    ...MD3DarkTheme.colors,
    primary: mono.text,
    onPrimary: '#000000',
    primaryContainer: '#1A1A1A',
    onPrimaryContainer: mono.text,
    secondary: mono.soft,
    surface: mono.card,
    surfaceVariant: '#141414',
    background: mono.card,
    onSurface: mono.text,
    onSurfaceVariant: mono.soft,
    onBackground: mono.text,
    outline: '#3A3A3A',
    outlineVariant: mono.line,
    error: mono.bad,
    elevation: {
      ...MD3DarkTheme.colors.elevation,
      level0: 'transparent',
      level1: mono.card,
      level2: mono.card,
      level3: mono.card,
    },
  },
};

export const styles = StyleSheet.create({
  card: {
    marginVertical: 6,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: mono.line,
    backgroundColor: mono.card,
  },
  hint: {color: mono.soft},
  body: {gap: 18},
  block: {gap: 6},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12},
  grow: {flex: 1},
  arrow: {marginRight: 16},
  start: {alignSelf: 'flex-start'},
});

/** A pale line under a title or a control. */
export const Hint = ({children}: {children: ReactNode}) => (
  <Text variant="bodySmall" style={styles.hint}>
    {children}
  </Text>
);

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
    <ThemeProvider theme={monoTheme}>
      <Card mode="contained" style={styles.card}>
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
    </ThemeProvider>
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
      style={{color: result.bad ? mono.bad : mono.text}}>
      {result.text}
    </Text>
  ) : null;
  return {run, message};
};
