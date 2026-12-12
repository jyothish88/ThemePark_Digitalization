// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- consumers compile this file and need the ambient qrcode types
/// <reference path="./qrcode.d.ts" />
import { Fragment, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  View,
  useWindowDimensions,
} from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import QR from 'qrcode/lib/core/qrcode';
import { Button, Text } from './primitives';
import { breakpoints, radius, space, useTheme } from './theme';

export function useBreakpoint() {
  const { width } = useWindowDimensions();
  return { width, sideNav: width >= breakpoints.sideNav, split: width >= breakpoints.split };
}

/** Two columns (list + map) at ≥ 1024 px, stacked below that. */
export function ResponsiveSplitView({
  primary,
  secondary,
  secondaryFirstOnPhone = false,
}: {
  primary: ReactNode;
  secondary: ReactNode;
  secondaryFirstOnPhone?: boolean;
}) {
  const { split } = useBreakpoint();
  if (split)
    return (
      <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 0 }}>{primary}</View>
        <View style={{ flex: 1, minWidth: 0 }}>{secondary}</View>
      </View>
    );
  const a = <Fragment key="primary">{primary}</Fragment>;
  const b = <Fragment key="secondary">{secondary}</Fragment>;
  return <View style={{ gap: space.lg }}>{secondaryFirstOnPhone ? [b, a] : [a, b]}</View>;
}

/** Modal sheet from the bottom on phones, centred dialog on wide screens. */
export function BottomSheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const { sideNav } = useBreakpoint();
  return (
    <Modal
      visible={visible}
      transparent
      animationType={sideNav ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: sideNav ? 'center' : 'flex-end', alignItems: 'center' }}
      >
        <Pressable
          accessibilityLabel="Close"
          onPress={onClose}
          style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)' }}
        />
        <View
          accessibilityViewIsModal
          style={{
            width: '100%',
            maxWidth: 560,
            backgroundColor: colors.surface,
            borderRadius: radius.lg,
            borderBottomLeftRadius: sideNav ? radius.lg : 0,
            borderBottomRightRadius: sideNav ? radius.lg : 0,
            padding: space.xl,
            gap: space.lg,
          }}
        >
          <Text variant="heading">{title}</Text>
          {children}
          <Button title="Close" variant="ghost" onPress={onClose} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** QR rendered as SVG rects from the pure-JS encoder: no native module, works on web and in Expo Go. */
export function QRCode({
  value,
  size = 240,
  label,
}: {
  value: string;
  size?: number;
  label: string;
}) {
  const { modules } = QR.create(value, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  const quiet = 4;
  const total = n + quiet * 2;
  const cells: ReactNode[] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (modules.data[y * n + x])
        cells.push(
          <Rect
            key={`${x}-${y}`}
            x={x + quiet}
            y={y + quiet}
            width={1.02}
            height={1.02}
            fill="#000"
          />,
        );
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ alignSelf: 'center', backgroundColor: '#FFF', borderRadius: radius.md }}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${total} ${total}`}>
        <Rect x={0} y={0} width={total} height={total} fill="#FFF" />
        {cells}
      </Svg>
    </View>
  );
}
