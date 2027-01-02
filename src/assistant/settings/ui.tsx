import React, {useCallback, useState, type ReactNode} from 'react';
import {StyleSheet, View, type StyleProp, type ViewStyle} from 'react-native';

import LinearGradient from 'react-native-linear-gradient';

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
  soft: '#9A9A9A',
  bad: '#FF6B6B',
  good: '#7CE3A1',
};

/**
 * The depth of every surface: lit from above, a shade lighter at the top, a
 * thin bright edge where the light falls, and a shadow underneath.
 */
export const depth = {
  card: ['#1C1C1F', '#0C0C0E'],
  raised: ['#2A2A2E', '#141416'],
  pressed: ['#111113', '#1A1A1D'],
  light: ['#FFFFFF', '#D6D6D6'],
  edge: 'rgba(255,255,255,0.14)',
  rim: 'rgba(255,255,255,0.05)',
};

/** Buttons, switches, fields and lists inside the cards follow this. */
export const monoTheme = {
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
    marginVertical: 8,
    borderRadius: 22,
    backgroundColor: mono.card,
    // Android draws the shadow from the elevation; iOS from the shadow*.
    elevation: 10,
    shadowColor: '#000000',
    shadowOpacity: 0.55,
    shadowRadius: 14,
    shadowOffset: {width: 0, height: 8},
  },
  surface: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: depth.rim,
    borderTopColor: depth.edge,
  },
  glowWrap: {
    borderRadius: 16,
    backgroundColor: '#E8E8E8',
    elevation: 12,
    // A soft white glow around the main button (Android 9 and later).
    shadowColor: '#FFFFFF',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: {width: 0, height: 0},
  },
  glow: {
    borderRadius: 16,
    minHeight: 52,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.25)',
    borderTopColor: 'rgba(255,255,255,0.9)',
  },
  glowRipple: {borderRadius: 16},
  glowOff: {opacity: 0.4, elevation: 0},
  glowText: {color: '#000000', fontWeight: '700', letterSpacing: 0.3},
  tabs: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: 18,
    backgroundColor: '#070708',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: depth.rim,
    marginVertical: 8,
  },
  tab: {flex: 1, borderRadius: 14},
  // No flex here: inside an auto-height box it could shrink to nothing.
  tabRipple: {borderRadius: 14},
  tabFace: {
    minHeight: 42,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabText: {color: mono.soft},
  tabTextOn: {color: '#000000'},
  tabOn: {
    elevation: 6,
    backgroundColor: '#E8E8E8',
    shadowColor: '#FFFFFF',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: {width: 0, height: 0},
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
      <Surface3D>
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
          <Card.Content style={innerStyles.content}>
            <View style={styles.body}>{children}</View>
          </Card.Content>
        ) : null}
      </Surface3D>
    </ThemeProvider>
  );
};

const innerStyles = StyleSheet.create({
  content: {paddingBottom: 18},
});

/** A raised card: shadow underneath, lit edge on top, gradient face. */
export const Surface3D = ({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) => (
  <View style={[styles.card, style]}>
    <LinearGradient colors={depth.card} style={styles.surface}>
      {children}
    </LinearGradient>
  </View>
);

/** The one main action of a screen: bright, raised, with a soft glow. */
export const GlowButton = ({
  label,
  onPress,
  disabled = false,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}) => (
  <View style={[styles.glowWrap, disabled && styles.glowOff]}>
    <TouchableRipple
      borderless
      style={styles.glowRipple}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{disabled}}
      onPress={onPress}>
      <LinearGradient colors={depth.light} style={styles.glow}>
        <Text variant="titleMedium" style={styles.glowText}>
          {label}
        </Text>
      </LinearGradient>
    </TouchableRipple>
  </View>
);

/** Two or more tabs; the chosen one is lifted and lit. */
export const Tabs = <T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{id: T; label: string}>;
  value: T;
  onChange: (id: T) => void;
}) => (
  <View style={styles.tabs} accessibilityRole="tablist">
    {options.map(option => {
      const on = option.id === value;
      return (
        <View key={option.id} style={[styles.tab, on && styles.tabOn]}>
          <TouchableRipple
            borderless
            style={styles.tabRipple}
            accessibilityRole="tab"
            accessibilityState={{selected: on}}
            onPress={() => onChange(option.id)}>
            <LinearGradient
              colors={on ? depth.light : ['transparent', 'transparent']}
              style={styles.tabFace}>
              <Text
                variant="titleSmall"
                style={on ? styles.tabTextOn : styles.tabText}>
                {option.label}
              </Text>
            </LinearGradient>
          </TouchableRipple>
        </View>
      );
    })}
  </View>
);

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
