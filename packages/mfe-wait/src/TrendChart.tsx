import { Row, Text, space, useTheme } from '@parkpal/ui';
import { View } from 'react-native';
import Svg, { Line, Polyline, Text as SvgText } from 'react-native-svg';

type Pt = { hour: number; waitMin: number };
const W = 320;
const H = 140;
const PAD = 24;

/** Today's waits against the 30-day typical for each hour (9:00–21:00). */
export function TrendChart({ today, typical }: { today: Pt[]; typical: Pt[] }) {
  const { colors } = useTheme();
  const max = Math.max(15, ...today.map((p) => p.waitMin), ...typical.map((p) => p.waitMin));
  const x = (h: number) => PAD + ((h - 9) / 12) * (W - PAD * 2);
  const y = (m: number) => H - PAD - (m / max) * (H - PAD * 2);
  const line = (pts: Pt[]) => pts.filter((p) => p.hour >= 9 && p.hour <= 21).map((p) => `${x(p.hour)},${y(p.waitMin)}`).join(' ');
  const peak = typical.reduce<Pt | null>((a, b) => (!a || b.waitMin > a.waitMin ? b : a), null);
  return (
    <View accessible accessibilityLabel={`Wait trend. Typically busiest around ${peak ? `${peak.hour}:00 at ${peak.waitMin} minutes` : 'unknown'}.`} style={{ gap: space.sm }}>
      <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
        <Line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} stroke={colors.border} />
        {[9, 12, 15, 18, 21].map((h) => (
          <SvgText key={h} x={x(h)} y={H - 6} fontSize={10} fill={colors.textMuted} textAnchor="middle">{`${h}:00`}</SvgText>
        ))}
        <SvgText x={4} y={PAD} fontSize={10} fill={colors.textMuted}>{`${Math.round(max)}m`}</SvgText>
        <Polyline points={line(typical)} fill="none" stroke={colors.textMuted} strokeWidth={2} strokeDasharray="5 4" />
        <Polyline points={line(today)} fill="none" stroke={colors.primary} strokeWidth={3} />
      </Svg>
      <Row gap={space.lg}>
        <Text variant="caption" color={colors.primary}>━ Today</Text>
        <Text variant="caption" muted>┅ Typical day</Text>
      </Row>
    </View>
  );
}
