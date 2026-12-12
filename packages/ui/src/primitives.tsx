import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text as RNText,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { radius, space, TOUCH, useTheme } from './theme';

type TextVariant = 'title' | 'heading' | 'body' | 'label' | 'caption';
const SIZES: Record<TextVariant, TextStyle> = {
  title: { fontSize: 26, fontWeight: '700' },
  heading: { fontSize: 19, fontWeight: '700' },
  body: { fontSize: 16 },
  label: { fontSize: 15, fontWeight: '600' },
  caption: { fontSize: 13 },
};

export function Text(p: {
  children: ReactNode;
  variant?: TextVariant;
  muted?: boolean;
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  accessibilityRole?: 'header' | 'alert';
}) {
  const { colors } = useTheme();
  const v = p.variant ?? 'body';
  return (
    <RNText
      numberOfLines={p.numberOfLines}
      accessibilityRole={
        p.accessibilityRole ?? (v === 'title' || v === 'heading' ? 'header' : undefined)
      }
      maxFontSizeMultiplier={1.6}
      style={[SIZES[v], { color: p.color ?? (p.muted ? colors.textMuted : colors.text) }, p.style]}
    >
      {p.children}
    </RNText>
  );
}

export function Button(p: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const v = p.variant ?? 'primary';
  const bg = {
    primary: colors.primary,
    secondary: colors.surfaceAlt,
    danger: colors.danger,
    ghost: 'transparent',
  }[v];
  const fg = {
    primary: colors.onPrimary,
    secondary: colors.text,
    danger: '#FFFFFF',
    ghost: colors.primary,
  }[v];
  const off = p.disabled || p.loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.accessibilityLabel ?? p.title}
      accessibilityHint={p.accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!p.loading }}
      disabled={off}
      onPress={p.onPress}
      style={({ pressed }) => [
        {
          minHeight: TOUCH,
          paddingHorizontal: space.lg,
          borderRadius: radius.md,
          backgroundColor: bg,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: off ? 0.5 : pressed ? 0.8 : 1,
        },
        p.style,
      ]}
    >
      {p.loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text variant="label" color={fg}>
          {p.title}
        </Text>
      )}
    </Pressable>
  );
}

export function Card(p: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const style = [
    {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      padding: space.lg,
      borderWidth: 1,
      borderColor: colors.border,
      gap: space.sm,
    },
    p.style,
  ];
  if (!p.onPress) return <View style={style}>{p.children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.accessibilityLabel}
      onPress={p.onPress}
      style={({ pressed }) => [style, { opacity: pressed ? 0.85 : 1, minHeight: TOUCH }]}
    >
      {p.children}
    </Pressable>
  );
}

export function Row(p: {
  children: ReactNode;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  wrap?: boolean;
}) {
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: p.gap ?? space.sm,
          flexWrap: p.wrap ? 'wrap' : 'nowrap',
        },
        p.style,
      ]}
    >
      {p.children}
    </View>
  );
}

/** Scrolling page body, centred with a max width on large screens. */
export function Screen(p: { children: ReactNode; scroll?: boolean; maxWidth?: number }) {
  const { colors } = useTheme();
  const inner = (
    <View
      style={{
        width: '100%',
        maxWidth: p.maxWidth ?? 960,
        alignSelf: 'center',
        padding: space.lg,
        gap: space.lg,
      }}
    >
      {p.children}
    </View>
  );
  if (p.scroll === false)
    return <View style={{ flex: 1, backgroundColor: colors.bg }}>{inner}</View>;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingBottom: space.xxl }}
    >
      {inner}
    </ScrollView>
  );
}

export function TextField(p: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  secure?: boolean;
  keyboardType?: 'default' | 'email-address' | 'number-pad';
  autoComplete?: 'email' | 'current-password' | 'new-password' | 'name' | 'off';
  error?: string | null;
  placeholder?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label">{p.label}</Text>
      <TextInput
        accessibilityLabel={p.label}
        value={p.value}
        onChangeText={p.onChangeText}
        secureTextEntry={p.secure}
        keyboardType={p.keyboardType}
        autoComplete={p.autoComplete}
        autoCapitalize="none"
        placeholder={p.placeholder}
        placeholderTextColor={colors.textMuted}
        style={{
          minHeight: TOUCH,
          borderWidth: 1,
          borderColor: p.error ? colors.danger : colors.border,
          borderRadius: radius.md,
          paddingHorizontal: space.md,
          color: colors.text,
          backgroundColor: colors.surface,
          fontSize: 16,
        }}
      />
      {p.error ? (
        <Text variant="caption" color={colors.danger}>
          {p.error}
        </Text>
      ) : null}
    </View>
  );
}

export function Chip(p: { label: string; selected?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!p.selected }}
      onPress={p.onPress}
      style={{
        minHeight: TOUCH,
        paddingHorizontal: space.md,
        borderRadius: radius.pill,
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: p.selected ? colors.primary : colors.border,
        backgroundColor: p.selected ? colors.primary : colors.surface,
      }}
    >
      <Text variant="label" color={p.selected ? colors.onPrimary : colors.text}>
        {p.label}
      </Text>
    </Pressable>
  );
}
