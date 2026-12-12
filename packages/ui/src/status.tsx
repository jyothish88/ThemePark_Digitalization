import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, View } from 'react-native';
import { Button, Row, Text } from './primitives';
import { radius, space, useTheme, waitBand, waitColors } from './theme';

/** Wait as colour + number + words, never colour alone (guide Part E). */
export function WaitBadge({
  waitMin,
  status = 'OPEN',
  size = 'md',
}: {
  waitMin: number | null;
  status?: string;
  size?: 'md' | 'lg';
}) {
  const { colors } = useTheme();
  const band = waitBand(waitMin, status);
  const [fg, bg] = waitColors(colors, band);
  const label =
    status === 'PAUSED'
      ? 'Paused'
      : status === 'CLOSED'
        ? 'Closed'
        : waitMin === null
          ? 'No data'
          : `${waitMin} min`;
  const words = { low: 'short wait', mid: 'medium wait', high: 'long wait', none: '' }[band];
  return (
    <View
      accessible
      accessibilityLabel={`${label}${words ? `, ${words}` : ''}`}
      style={{
        backgroundColor: bg,
        borderRadius: radius.pill,
        paddingHorizontal: space.md,
        paddingVertical: size === 'lg' ? space.sm : space.xs,
        alignSelf: 'flex-start',
      }}
    >
      <Text variant={size === 'lg' ? 'heading' : 'label'} color={fg}>
        {label}
      </Text>
    </View>
  );
}

export function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}) {
  const { colors } = useTheme();
  const [fg, bg] = {
    neutral: [colors.waitNone, colors.waitNoneBg],
    success: [colors.waitLow, colors.waitLowBg],
    warning: [colors.waitMid, colors.waitMidBg],
    danger: [colors.waitHigh, colors.waitHighBg],
    info: [colors.primary, colors.surfaceAlt],
  }[tone];
  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: radius.pill,
        paddingHorizontal: space.md,
        paddingVertical: space.xs,
        alignSelf: 'flex-start',
      }}
    >
      <Text variant="caption" color={fg} style={{ fontWeight: '700' }}>
        {label}
      </Text>
    </View>
  );
}

export function Skeleton({ height = 72, count = 3 }: { height?: number; count?: number }) {
  const { colors } = useTheme();
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: false }),
        Animated.timing(pulse, { toValue: 0.5, duration: 600, useNativeDriver: false }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [pulse]);
  return (
    <View accessibilityLabel="Loading" accessibilityRole="progressbar" style={{ gap: space.md }}>
      {Array.from({ length: count }, (_, i) => (
        <Animated.View
          key={i}
          style={{
            height,
            borderRadius: radius.lg,
            backgroundColor: colors.surfaceAlt,
            opacity: pulse,
          }}
        />
      ))}
    </View>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: { title: string; onPress: () => void };
}) {
  return (
    <View style={{ alignItems: 'center', padding: space.xl, gap: space.md }}>
      <Text variant="heading" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {body ? (
        <Text muted style={{ textAlign: 'center' }}>
          {body}
        </Text>
      ) : null}
      {action ? <Button title={action.title} onPress={action.onPress} /> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="alert"
      style={{ alignItems: 'center', padding: space.xl, gap: space.md }}
    >
      <Text variant="heading" color={colors.danger}>
        Couldn’t load this
      </Text>
      <Text muted style={{ textAlign: 'center' }}>
        {message}
      </Text>
      {onRetry ? <Button title="Try again" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

/** Loading / error / empty / data switch used by every screen. */
export function QueryView<T>(p: {
  query: { data: T | undefined; isPending: boolean; error: unknown; refetch: () => unknown };
  empty?: (d: T) => boolean;
  emptyState?: ReactNode;
  skeleton?: ReactNode;
  children: (d: T) => ReactNode;
}) {
  if (p.query.isPending) return <>{p.skeleton ?? <Skeleton />}</>;
  if (p.query.error || p.query.data === undefined)
    return (
      <ErrorState
        message={p.query.error instanceof Error ? p.query.error.message : 'Something went wrong'}
        onRetry={() => void p.query.refetch()}
      />
    );
  if (p.empty?.(p.query.data))
    return <>{p.emptyState ?? <EmptyState title="Nothing here yet" />}</>;
  return <>{p.children(p.query.data)}</>;
}

/** "Opens in 12:04" style countdown that ticks every second. */
export function CountdownTimer({
  to,
  prefix,
  doneText,
}: {
  to: string | Date;
  prefix: string;
  doneText: string;
}) {
  const target = new Date(to).getTime();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.round((target - now) / 1000));
  if (left === 0) return <Text variant="label">{doneText}</Text>;
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  const txt = h
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
  return (
    <Row>
      <Text variant="label" accessibilityRole={undefined}>{`${prefix} ${txt}`}</Text>
    </Row>
  );
}
