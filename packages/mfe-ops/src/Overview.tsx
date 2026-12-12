import { useApiQuery, useOps } from '@parkpal/shell-sdk';
import {
  Card,
  QueryView,
  Row,
  StatusPill,
  space,
  Text,
  useTheme,
  waitBand,
  waitColors,
} from '@parkpal/ui';
import { View } from 'react-native';
import Svg, { Circle, Polygon, Text as SvgText } from 'react-native-svg';
import type { Alert, Kpis, OpsRide, ZoneHeat } from './types';

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card style={{ flexGrow: 1, flexBasis: 160 }}>
      <Text variant="caption" muted>
        {label}
      </Text>
      <Text variant="title">{value}</Text>
      {hint ? (
        <Text variant="caption" muted>
          {hint}
        </Text>
      ) : null}
    </Card>
  );
}

export function Overview() {
  const { api } = useOps();
  const kpis = useApiQuery<Kpis>(['ops', 'park', 'kpis'], () => api.GET('/ops/kpis') as never, {
    refetchInterval: 15_000,
  });
  const heat = useApiQuery<ZoneHeat[]>(
    ['ops', 'park', 'heatmap'],
    () => api.GET('/ops/heatmap') as never,
  );
  const rides = useApiQuery<OpsRide[]>(
    ['ops', 'park', 'rides'],
    () => api.GET('/ops/rides') as never,
  );
  const alerts = useApiQuery<Alert[]>(
    ['ops', 'park', 'alerts'],
    () => api.GET('/ops/alerts') as never,
  );
  return (
    <View style={{ gap: space.lg }}>
      <QueryView query={kpis}>
        {(k) => (
          <Row wrap gap={space.md}>
            <Tile
              label="Rides open"
              value={k.rides ? `${k.rides.open}` : '–'}
              hint={
                k.rides
                  ? `${k.rides.paused} paused · ${k.rides.closed} closed`
                  : 'ride service down'
              }
            />
            <Tile
              label="Average wait"
              value={k.avgWaitMin === null ? '–' : `${k.avgWaitMin} min`}
              hint={k.maxWaitMin === null ? undefined : `longest ${k.maxWaitMin} min`}
            />
            <Tile
              label="Passes booked today"
              value={k.passes ? `${k.passes.booked}` : '–'}
              hint={k.passes ? `of ${k.passes.capacity} places` : 'pass service down'}
            />
            <Tile
              label="Food orders, last hour"
              value={k.orders ? `${k.orders.lastHour}` : '–'}
              hint={
                k.orders
                  ? `${k.orders.active} cooking · ${k.orders.ready} waiting pickup`
                  : 'dining service down'
              }
            />
          </Row>
        )}
      </QueryView>
      <Row wrap gap={space.lg} style={{ alignItems: 'flex-start' }}>
        <Card style={{ flexGrow: 2, flexBasis: 360 }}>
          <Text variant="heading">Crowding by zone</Text>
          <QueryView query={heat}>
            {(z) => <Heatmap zones={z} rides={rides.data ?? []} />}
          </QueryView>
        </Card>
        <Card style={{ flexGrow: 1, flexBasis: 260 }}>
          <Text variant="heading">Alerts</Text>
          <QueryView
            query={alerts}
            empty={(a) => a.length === 0}
            emptyState={<Text muted>All quiet.</Text>}
          >
            {(list) => (
              <View accessibilityRole="list" style={{ gap: space.sm }}>
                {list.map((a) => (
                  <Row key={a.id} gap={space.sm}>
                    <StatusPill
                      label={a.severity}
                      tone={
                        a.severity === 'critical'
                          ? 'danger'
                          : a.severity === 'warning'
                            ? 'warning'
                            : 'info'
                      }
                    />
                    <Text style={{ flex: 1 }}>{a.message}</Text>
                  </Row>
                ))}
              </View>
            )}
          </QueryView>
        </Card>
      </Row>
    </View>
  );
}

/** The guest map's zone outlines, tinted by average wait, with every ride as a dot. */
function Heatmap({ zones, rides }: { zones: ZoneHeat[]; rides: OpsRide[] }) {
  const { colors } = useTheme();
  const label = zones
    .map(
      (z) => `${z.name}: ${z.avgWaitMin === null ? 'no data' : `${z.avgWaitMin} minute average`}`,
    )
    .join('. ');
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Zone crowding. ${label}`}
      style={{ width: '100%', aspectRatio: 1, maxWidth: 560 }}
    >
      <Svg viewBox="0 0 1000 1000" width="100%" height="100%">
        {zones.map((z) => {
          const [fg] = waitColors(colors, waitBand(z.avgWaitMin, 'OPEN'));
          const cx = z.polygon.reduce((s, p) => s + p[0], 0) / z.polygon.length;
          const cy = z.polygon.reduce((s, p) => s + p[1], 0) / z.polygon.length;
          return [
            <Polygon
              key={z.zoneId}
              points={z.polygon.map((p) => p.join(',')).join(' ')}
              fill={fg}
              fillOpacity={0.35}
              stroke={fg}
              strokeWidth={4}
            />,
            <SvgText
              key={`${z.zoneId}-t`}
              x={cx}
              y={cy}
              fill={colors.text}
              fontFamily="sans-serif"
              fontSize={28}
              fontWeight="700"
              textAnchor="middle"
            >
              {z.avgWaitMin === null ? z.name : `${z.name} · ${z.avgWaitMin}m`}
            </SvgText>,
          ];
        })}
        {rides.map((r) => (
          <Circle
            key={r.id}
            cx={r.x}
            cy={r.y}
            r={12}
            fill={r.status === 'OPEN' ? colors.text : colors.danger}
          />
        ))}
      </Svg>
    </View>
  );
}
