import { canTransitionOrder, type OrderStatus } from '@parkpal/contracts';
import { errorMessage, unwrap, useApiQuery, useOps } from '@parkpal/shell-sdk';
import { Button, Card, Chip, QueryView, Row, space, Text, useTheme } from '@parkpal/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, View, type LayoutChangeEvent } from 'react-native';
import { dropColumn } from './drop';
import type { OpsOrder } from './types';

const COLUMNS: { status: OrderStatus; title: string; next: string }[] = [
  { status: 'PLACED', title: 'New', next: 'Start cooking' },
  { status: 'PREPARING', title: 'Cooking', next: 'Mark ready' },
  { status: 'READY', title: 'Ready for pickup', next: 'Picked up' },
];
const NEXT: Partial<Record<OrderStatus, OrderStatus>> = {
  PLACED: 'PREPARING',
  PREPARING: 'READY',
  READY: 'PICKED_UP',
};

export function KitchenBoard() {
  const { api } = useOps();
  const cafes = useApiQuery<{ id: string; name: string }[]>(
    ['ops', 'cafes'],
    () => api.GET('/ops/cafes') as never,
    { staleTime: Infinity },
  );
  const [cafe, setCafe] = useState<string | null>(null);
  const cafeId = cafe ?? cafes.data?.[0]?.id ?? null;
  const orders = useApiQuery<OpsOrder[]>(
    ['ops', 'orders', cafeId],
    () => api.GET('/ops/orders', { params: { query: { cafe: cafeId! } } }) as never,
    { enabled: !!cafeId, refetchInterval: 30_000 },
  );
  const [width, setWidth] = useState(0);
  const colWidth = width / COLUMNS.length;
  return (
    <View style={{ gap: space.lg }}>
      <Row wrap>
        {(cafes.data ?? []).map((c) => (
          <Chip
            key={c.id}
            label={c.name}
            selected={cafeId === c.id}
            onPress={() => setCafe(c.id)}
          />
        ))}
      </Row>
      <Text variant="caption" muted>
        Drag a ticket to the next column, or use its button.
      </Text>
      {cafeId ? (
        <QueryView query={orders}>
          {(list) => (
            <View
              onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
              style={{ flexDirection: 'row', gap: 0 }}
            >
              {COLUMNS.map((col, i) => {
                const inCol = list.filter((o) => o.status === col.status);
                return (
                  <View
                    key={col.status}
                    accessibilityRole="list"
                    accessibilityLabel={`${col.title}, ${inCol.length} orders`}
                    style={{ flex: 1, paddingHorizontal: space.xs, gap: space.sm, zIndex: 0 }}
                  >
                    <Text variant="label">{`${col.title} (${inCol.length})`}</Text>
                    {inCol.map((o) => (
                      <Ticket key={o.id} order={o} column={i} colWidth={colWidth} />
                    ))}
                  </View>
                );
              })}
            </View>
          )}
        </QueryView>
      ) : null}
    </View>
  );
}

function Ticket({
  order,
  column,
  colWidth,
}: {
  order: OpsOrder;
  column: number;
  colWidth: number;
}) {
  const { api, notify } = useOps();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const pos = useRef(new Animated.ValueXY()).current;
  const [dragging, setDragging] = useState(false);

  const move = async (to: OrderStatus) => {
    if (!canTransitionOrder(order.status, to))
      return notify({
        title: `Can't move an order from ${order.status.toLowerCase()} to ${to.toLowerCase()}`,
        tone: 'warning',
      });
    setBusy(true);
    try {
      await unwrap(
        api.PATCH('/ops/orders/{id}/status', {
          params: { path: { id: order.id } },
          body: { status: to },
        }),
      );
      await qc.invalidateQueries({ queryKey: ['ops', 'orders'] });
    } catch (e) {
      notify({ title: 'Couldn’t update the order', body: errorMessage(e), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const moveRef = useRef(move);
  moveRef.current = move;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8,
        onPanResponderGrant: () => setDragging(true),
        onPanResponderMove: Animated.event([null, { dx: pos.x, dy: pos.y }], {
          useNativeDriver: false,
        }),
        onPanResponderRelease: (_e, g) => {
          setDragging(false);
          Animated.spring(pos, { toValue: { x: 0, y: 0 }, useNativeDriver: false }).start();
          const to = dropColumn(column, g.dx, colWidth, COLUMNS.length);
          if (to !== column) void moveRef.current(COLUMNS[to]!.status);
        },
        onPanResponderTerminate: () => {
          setDragging(false);
          pos.setValue({ x: 0, y: 0 });
        },
      }),
    [column, colWidth, pos],
  );

  const next = NEXT[order.status];
  const items = order.items.map((i) => `${i.qty}× ${i.name}`).join(', ');
  return (
    <Animated.View
      {...responder.panHandlers}
      style={{
        transform: pos.getTranslateTransform(),
        zIndex: dragging ? 10 : 0,
        opacity: busy ? 0.5 : 1,
        cursor: 'grab' as never,
      }}
    >
      <Card accessibilityLabel={`Order ${order.id.slice(0, 4)}: ${items}`}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="label">{`#${order.id.slice(0, 4).toUpperCase()}`}</Text>
          {order.pickupAt ? (
            <Text variant="caption" muted>
              {new Date(order.pickupAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
          ) : null}
        </Row>
        <Text>{items}</Text>
        {order.pickupWindow ? (
          <Text variant="caption" color={colors.success}>{`Window ${order.pickupWindow}`}</Text>
        ) : null}
        {next ? (
          <Button
            title={COLUMNS[column]!.next}
            variant="secondary"
            onPress={() => void move(next)}
            disabled={busy}
          />
        ) : null}
      </Card>
    </Animated.View>
  );
}
