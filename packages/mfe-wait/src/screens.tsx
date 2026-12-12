import { errorMessage, useApiQuery, useShell } from '@parkpal/shell-sdk';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  QueryView,
  ResponsiveSplitView,
  Row,
  Screen,
  Skeleton,
  StatusPill,
  Text,
  WaitBadge,
  space,
  useTheme,
} from '@parkpal/ui';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLiveWaits } from './live';
import { ParkMap } from './ParkMap';
import { TrendChart } from './TrendChart';
import { HOME_KEY, type ExploreHome, type MapData, type RideCard, type RideDetail } from './types';

const CATEGORIES = ['thrill', 'family', 'kids', 'water', 'dark'] as const;
type Sort = 'wait' | 'name';

function useMapData() {
  const { api } = useShell();
  return useApiQuery<MapData>(['explore', 'map'], () => api.GET('/explore/map') as never, {
    staleTime: Infinity,
  });
}

/** MFE 1 home: map + ride list, live waits, filters (guide C2). */
export function ExploreScreen() {
  const { api, navigate, me } = useShell();
  const { colors } = useTheme();
  useLiveWaits();
  const home = useApiQuery<ExploreHome>(HOME_KEY, () => api.GET('/explore/home'), {
    refetchInterval: 60_000,
  });
  const map = useMapData();
  const [category, setCategory] = useState<string | null>(null);
  const [fitsFamily, setFitsFamily] = useState(false);
  const [sort, setSort] = useState<Sort>('wait');
  const [selected, setSelected] = useState<string | null>(null);
  const hasFamily = (me?.family.length ?? 0) > 0;

  const rides = useMemo(() => {
    const list = (home.data?.rides ?? []).filter(
      (r) => (!category || r.category === category) && (!fitsFamily || r.cannotRide.length === 0),
    );
    return list.sort(
      sort === 'name'
        ? (a, b) => a.name.localeCompare(b.name)
        : (a, b) => (a.waitMin ?? 1e9) - (b.waitMin ?? 1e9) || a.name.localeCompare(b.name),
    );
  }, [home.data, category, fitsFamily, sort]);

  const list = (
    <View style={{ gap: space.md }}>
      <Row wrap>
        <Chip label="All" selected={!category} onPress={() => setCategory(null)} />
        {CATEGORIES.map((c) => (
          <Chip
            key={c}
            label={c[0]!.toUpperCase() + c.slice(1)}
            selected={category === c}
            onPress={() => setCategory(category === c ? null : c)}
          />
        ))}
      </Row>
      <Row wrap>
        {hasFamily ? (
          <Chip
            label="Everyone can ride"
            selected={fitsFamily}
            onPress={() => setFitsFamily(!fitsFamily)}
          />
        ) : null}
        <Chip label="Shortest wait" selected={sort === 'wait'} onPress={() => setSort('wait')} />
        <Chip label="A–Z" selected={sort === 'name'} onPress={() => setSort('name')} />
      </Row>
      <QueryView
        query={home}
        empty={() => rides.length === 0}
        emptyState={
          <EmptyState
            title="No rides match"
            body="Try clearing a filter."
            action={{
              title: 'Clear filters',
              onPress: () => {
                setCategory(null);
                setFitsFamily(false);
              },
            }}
          />
        }
      >
        {() => (
          <View style={{ gap: space.sm }}>
            {rides.map((r) => (
              <RideRow
                key={r.id}
                ride={r}
                selected={r.id === selected}
                onPress={() => navigate(`/ride/${r.id}`)}
              />
            ))}
          </View>
        )}
      </QueryView>
    </View>
  );

  const mapView =
    map.isPending || home.isPending ? (
      <Skeleton height={320} count={1} />
    ) : map.data && home.data ? (
      <ParkMap
        map={map.data}
        rides={home.data.rides}
        selectedId={selected}
        onSelect={(id) => (selected === id ? navigate(`/ride/${id}`) : setSelected(id))}
        dimIneligible={fitsFamily}
      />
    ) : (
      <Text muted>Map unavailable. The list shows the same waits.</Text>
    );

  return (
    <Screen maxWidth={1280}>
      <Row style={{ justifyContent: 'space-between' }} wrap>
        <Text variant="title">Explore</Text>
        {home.data?.weather ? (
          <StatusPill
            label={home.data.weather.summary}
            tone={home.data.weather.rainLikely ? 'warning' : 'info'}
          />
        ) : null}
      </Row>
      {home.data?.degraded ? (
        <Text variant="caption" color={colors.warning}>
          Some details are temporarily unavailable.
        </Text>
      ) : null}
      {selected && home.data ? (
        <SelectedRide
          ride={home.data.rides.find((r) => r.id === selected)!}
          onOpen={() => navigate(`/ride/${selected}`)}
        />
      ) : null}
      <ResponsiveSplitView primary={list} secondary={mapView} secondaryFirstOnPhone />
    </Screen>
  );
}

function SelectedRide({ ride, onOpen }: { ride: RideCard; onOpen: () => void }) {
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="heading">{ride.name}</Text>
        <WaitBadge waitMin={ride.waitMin} status={ride.status} />
      </Row>
      <Button title="See details" variant="secondary" onPress={onOpen} />
    </Card>
  );
}

function RideRow({
  ride,
  selected,
  onPress,
}: {
  ride: RideCard;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Card
      onPress={onPress}
      accessibilityLabel={`${ride.name}. ${ride.status === 'OPEN' ? `${ride.waitMin ?? 'unknown'} minute wait` : ride.status.toLowerCase()}. Open details.`}
      style={selected ? { borderColor: colors.primary, borderWidth: 2 } : undefined}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text variant="label">{ride.name}</Text>
          <Row wrap gap={space.xs}>
            <Text variant="caption" muted>
              {ride.category}
            </Text>
            {ride.minHeightCm ? (
              <Text variant="caption" muted>{`· min ${ride.minHeightCm} cm`}</Text>
            ) : null}
            {ride.hasPass ? <StatusPill label="Pass booked" tone="success" /> : null}
            {ride.cannotRide.length ? (
              <StatusPill label={`Too short: ${ride.cannotRide.join(', ')}`} tone="warning" />
            ) : null}
          </Row>
        </View>
        <WaitBadge waitMin={ride.waitMin} status={ride.status} />
      </Row>
    </Card>
  );
}

/** Ride detail: live wait, trend, who can ride, deep link to book a pass (MFE 2). */
export function RideDetailScreen({ rideId }: { rideId: string }) {
  const { api, navigate } = useShell();
  useLiveWaits();
  const q = useApiQuery<RideDetail>(
    ['explore', 'ride', rideId],
    () => api.GET('/explore/rides/{id}', { params: { path: { id: rideId } } }) as never,
    { refetchInterval: 30_000 },
  );
  const [routeFrom, setRouteFrom] = useState<string | null>(null);
  const map = useMapData();
  const route = useApiQuery<{
    points: { x: number; y: number }[];
    distanceM: number;
    walkMin: number;
  }>(
    ['explore', 'route', routeFrom, rideId],
    () => api.GET('/explore/route', { params: { query: { from: routeFrom!, to: rideId } } }),
    { enabled: !!routeFrom },
  );
  return (
    <Screen>
      <QueryView query={q} skeleton={<Skeleton height={120} count={3} />}>
        {(r) => (
          <>
            <Row style={{ justifyContent: 'space-between' }} wrap>
              <Text variant="title">{r.name}</Text>
              <WaitBadge waitMin={r.waitMin} status={r.status} size="lg" />
            </Row>
            {r.status === 'PAUSED' ? (
              <StatusPill
                label={`Paused${r.statusReason ? ` · ${r.statusReason}` : ''}`}
                tone="warning"
              />
            ) : null}
            {r.description ? <Text muted>{r.description}</Text> : null}
            <Card>
              <Text variant="label">Who can ride</Text>
              <Text>
                {r.minHeightCm ? `Minimum height ${r.minHeightCm} cm` : 'No height limit'}
              </Text>
              {r.canRide.length ? <Text>{`✓ ${r.canRide.join(', ')}`}</Text> : null}
              {r.cannotRide.length ? (
                <Text>{`✗ Too short: ${r.cannotRide.join(', ')}`}</Text>
              ) : null}
              <Text
                variant="caption"
                muted
              >{`${r.durationMin} min ride · thrill ${r.thrillLevel}/5${r.rainSensitive ? ' · closes in rain' : ''}`}</Text>
            </Card>
            <Card>
              <Text variant="label">Wait through the day</Text>
              <TrendChart today={r.trend.today} typical={r.trend.typical} />
            </Card>
            <Button
              title={
                r.hasPass
                  ? 'View my pass'
                  : r.status === 'OPEN'
                    ? 'Skip the line: get a virtual pass'
                    : 'Passes are paused while this ride is stopped'
              }
              onPress={() => navigate(r.hasPass ? '/passes' : `/passes/book?ride=${r.id}`)}
              disabled={!r.hasPass && r.status !== 'OPEN'}
            />
            <Card>
              <Text variant="label">Walk here from</Text>
              <Row wrap>
                {(map.data?.zones ?? []).map((z) => (
                  <Chip
                    key={z.id}
                    label={z.name}
                    selected={routeFrom === z.id}
                    onPress={() => setRouteFrom(z.id)}
                  />
                ))}
              </Row>
              {route.error ? <Text muted>{errorMessage(route.error)}</Text> : null}
              {route.data && map.data ? (
                <>
                  <Text>{`About ${route.data.walkMin} min walk (${route.data.distanceM} m)`}</Text>
                  <ParkMap
                    map={map.data}
                    rides={[r]}
                    selectedId={r.id}
                    onSelect={() => {}}
                    route={route.data.points}
                    me={route.data.points[0] ?? null}
                  />
                </>
              ) : null}
            </Card>
          </>
        )}
      </QueryView>
    </Screen>
  );
}
