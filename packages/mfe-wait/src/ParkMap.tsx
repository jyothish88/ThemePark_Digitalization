import { Button, Row, Text, space, useTheme, waitBand, waitColors, radius } from '@parkpal/ui';
import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Polyline, SvgXml } from 'react-native-svg';
import type { MapData, RideCard } from './types';

const GRID = 1000;

export interface ParkMapProps {
  map: MapData;
  rides: RideCard[];
  selectedId?: string | null;
  onSelect: (rideId: string) => void;
  /** Dim rides someone in the family is too short for. */
  dimIneligible?: boolean;
  me?: { x: number; y: number } | null;
  route?: { x: number; y: number }[] | null;
}

/**
 * Custom park map (guide D3): the generated SVG base layer plus live overlays in the same 1000×1000 space.
 * Pan by dragging, zoom with the buttons. The whole layer is transformed, so markers stay aligned and tappable.
 */
export function ParkMap({ map, rides, selectedId, onSelect, dimIneligible, me, route }: ParkMapProps) {
  const { colors } = useTheme();
  const [size, setSize] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const start = useRef(pan);
  const clamp = (p: { x: number; y: number }, z = zoom) => {
    const max = (size * (z - 1)) / 2;
    return { x: Math.max(-max, Math.min(max, p.x)), y: Math.max(-max, Math.min(max, p.y)) };
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        // Only claim real drags, so taps still reach the ride markers.
        onMoveShouldSetPanResponder: (_e, g) => zoom > 1 && Math.abs(g.dx) + Math.abs(g.dy) > 6,
        onPanResponderGrant: () => (start.current = pan),
        onPanResponderMove: (_e, g) => setPan(clamp({ x: start.current.x + g.dx, y: start.current.y + g.dy })),
      }),
    [zoom, pan, size],
  );
  const setZ = (z: number) => {
    setZoom(z);
    setPan((p) => clamp(p, z));
  };
  const byId = new Map(rides.map((r) => [r.id, r]));

  return (
    <View style={{ gap: space.sm }}>
      <View
        onLayout={(e: LayoutChangeEvent) => setSize(e.nativeEvent.layout.width)}
        accessibilityLabel="Park map. Use the ride list for the same information."
        style={{ width: '100%', aspectRatio: 1, overflow: 'hidden', borderRadius: radius.lg, backgroundColor: colors.surfaceAlt }}
        {...responder.panHandlers}
      >
        {size > 0 ? (
          <View style={{ width: size, height: size, transform: [{ translateX: pan.x }, { translateY: pan.y }, { scale: zoom }] }}>
            <SvgXml xml={map.svg} width={size} height={size} style={{ position: 'absolute' }} />
            <Svg width={size} height={size} viewBox={`0 0 ${GRID} ${GRID}`} style={{ position: 'absolute' }}>
              {route && route.length > 1 ? <Polyline points={route.map((p) => `${p.x},${p.y}`).join(' ')} stroke={colors.primary} strokeWidth={8} strokeDasharray="16 10" fill="none" /> : null}
              {me ? (
                <G>
                  <Circle cx={me.x} cy={me.y} r={22} fill={colors.primary} opacity={0.25} />
                  <Circle cx={me.x} cy={me.y} r={11} fill={colors.primary} stroke="#FFFFFF" strokeWidth={4} />
                </G>
              ) : null}
            </Svg>
            {map.rides.map((m) => {
              const r = byId.get(m.id);
              if (!r) return null;
              const [fg] = waitColors(colors, waitBand(r.waitMin, r.status));
              const sel = m.id === selectedId;
              const d = (sel ? 34 : 26) * 2 * (size / GRID);
              return (
                <Pressable
                  key={m.id}
                  onPress={() => onSelect(m.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.name}, ${r.status === 'OPEN' ? `${r.waitMin ?? 'unknown'} minute wait` : r.status.toLowerCase()}`}
                  hitSlop={Math.max(0, (44 - d) / 2)}
                  style={{
                    position: 'absolute', left: (m.x / GRID) * size - d / 2, top: (m.y / GRID) * size - d / 2, width: d, height: d, borderRadius: d / 2,
                    backgroundColor: fg, borderWidth: sel ? 3 : 2, borderColor: sel ? colors.text : '#FFFFFF', alignItems: 'center', justifyContent: 'center',
                    opacity: dimIneligible && r.cannotRide.length > 0 ? 0.35 : 1,
                  }}
                >
                  <Text variant="caption" color="#FFFFFF" style={{ fontWeight: '700', fontSize: Math.max(9, d * 0.38) }}>{r.status === 'OPEN' ? String(r.waitMin ?? '–') : 'II'}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>
      <Row wrap style={{ justifyContent: 'space-between' }}>
        <Row gap={space.xs}>
          <Button title="−" variant="secondary" onPress={() => setZ(Math.max(1, zoom - 0.5))} accessibilityHint="Zoom out" disabled={zoom <= 1} />
          <Button title="+" variant="secondary" onPress={() => setZ(Math.min(3, zoom + 0.5))} accessibilityHint="Zoom in" disabled={zoom >= 3} />
          <Button title="Reset" variant="ghost" onPress={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} />
        </Row>
        <Legend />
      </Row>
    </View>
  );
}

function Legend() {
  const { colors } = useTheme();
  const items = [['low', '< 15'], ['mid', '15–45'], ['high', '> 45'], ['none', 'Paused']] as const;
  return (
    <Row gap={space.md} wrap>
      {items.map(([b, label]) => (
        <Row key={b} gap={space.xs}>
          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: waitColors(colors, b)[0] }} />
          <Text variant="caption" muted>{label}</Text>
        </Row>
      ))}
    </Row>
  );
}
