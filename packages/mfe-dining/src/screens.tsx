import { newIdempotencyKey } from '@parkpal/api-client';
import { errorMessage, unwrap, useApiQuery, useLiveEvent, useShell } from '@parkpal/shell-sdk';
import { BottomSheet, Button, Card, Chip, EmptyState, QRCode, QueryView, Row, Screen, Skeleton, StatusPill, Text, space, useTheme } from '@parkpal/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { CardCheckout } from './Checkout';
import { money, type Cafe, type Menu, type OrderView } from './types';

const BUSY = { low: ['Quiet', 'success'], medium: ['Busy', 'warning'], high: ['Very busy', 'danger'] } as const;
const STEPS: OrderView['status'][] = ['PLACED', 'PREPARING', 'READY', 'PICKED_UP'];
const STEP_LABEL = { PLACED: 'Order received', PREPARING: 'Cooking', READY: 'Ready for pickup', PICKED_UP: 'Picked up', CANCELLED: 'Cancelled' };

export function CafesScreen() {
  const { api, navigate } = useShell();
  const cafes = useApiQuery<Cafe[]>(['dining', 'cafes'], () => api.GET('/dining/cafes', { params: { query: {} } }) as never, { refetchInterval: 30_000 });
  const orders = useApiQuery<OrderView[]>(['dining', 'orders'], () => api.GET('/dining/orders') as never);
  const live = (orders.data ?? []).filter((o) => o.status === 'PLACED' || o.status === 'PREPARING' || o.status === 'READY');
  return (
    <Screen>
      <Text variant="title">Dine</Text>
      <Text muted>Order ahead and pick up at a window. No queue at the till.</Text>
      {live.map((o) => (
        <Card key={o.id} onPress={() => navigate(`/order/${o.id}`)} accessibilityLabel={`Order ${STEP_LABEL[o.status]}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="label">Your order</Text>
            <StatusPill label={STEP_LABEL[o.status]} tone={o.status === 'READY' ? 'success' : 'info'} />
          </Row>
          {o.status === 'READY' && o.pickupWindow ? <Text>{`Pick up at window ${o.pickupWindow}`}</Text> : null}
        </Card>
      ))}
      <QueryView query={cafes} empty={(d) => d.length === 0}>
        {(list) => (
          <View style={{ gap: space.md }}>
            {list.map((c) => (
              <Card key={c.id} onPress={() => navigate(`/cafe/${c.id}`)} accessibilityLabel={`${c.name}, ${c.cuisine}, ${c.open ? `${BUSY[c.busy][0]}, ready in about ${c.readyInMin} minutes` : 'closed'}`}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text variant="heading">{c.name}</Text>
                  {c.open ? <StatusPill label={BUSY[c.busy][0]} tone={BUSY[c.busy][1]} /> : <StatusPill label="Closed" />}
                </Row>
                <Text muted>{`${c.cuisine} · ${c.opens}–${c.closes}`}</Text>
                {c.open ? <Text variant="caption">{`Ready in about ${c.readyInMin} min · ${c.queuedOrders} orders ahead`}</Text> : null}
              </Card>
            ))}
          </View>
        )}
      </QueryView>
    </Screen>
  );
}

const PICKUP = [
  { label: 'As soon as ready', min: 0 },
  { label: 'In 30 min', min: 30 },
  { label: 'In 1 hour', min: 60 },
];

export function MenuScreen({ cafeId }: { cafeId: string }) {
  const { api, navigate, notify } = useShell();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const menu = useApiQuery<Menu>(['dining', 'menu', cafeId], () => api.GET('/dining/cafes/{id}/menu', { params: { path: { id: cafeId } } }) as never, { staleTime: 600_000 });
  const cafes = useApiQuery<Cafe[]>(['dining', 'cafes'], () => api.GET('/dining/cafes', { params: { query: {} } }) as never);
  const cafe = cafes.data?.find((c) => c.id === cafeId);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [vegOnly, setVegOnly] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [pickupMin, setPickupMin] = useState(0);
  const key = useRef(newIdempotencyKey());

  const items = useMemo(() => new Map((menu.data?.categories ?? []).flatMap((c) => c.items.map((i) => [i.id, i] as const))), [menu.data]);
  const lines = Object.entries(cart).filter(([, q]) => q > 0);
  const total = lines.reduce((s, [id, q]) => s + (items.get(id)?.priceCents ?? 0) * q, 0);
  const count = lines.reduce((s, [, q]) => s + q, 0);
  const add = (id: string, d: number) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(20, (c[id] ?? 0) + d)) }));

  const place = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/dining/orders', {
          params: { header: { 'Idempotency-Key': key.current } },
          body: { cafeId, items: lines.map(([menuItemId, qty]) => ({ menuItemId, qty })), pickupAt: pickupMin ? new Date(Date.now() + pickupMin * 60_000).toISOString() : null },
        }),
      ),
    onSuccess: (o) => {
      setCart({});
      setCheckout(false);
      key.current = newIdempotencyKey();
      void qc.invalidateQueries({ queryKey: ['dining'] });
      notify({ title: 'Order placed', body: 'We’ll tell you when it’s ready.', tone: 'success' });
      navigate(`/order/${o.id}`);
    },
    onError: () => (key.current = newIdempotencyKey()),
  });

  return (
    <Screen>
      <Text variant="title">{cafe?.name ?? 'Menu'}</Text>
      {cafe && !cafe.open ? <StatusPill label={`Closed · opens ${cafe.opens}`} tone="warning" /> : null}
      <Row><Chip label="Vegetarian only" selected={vegOnly} onPress={() => setVegOnly(!vegOnly)} /></Row>
      <QueryView query={menu} skeleton={<Skeleton height={64} count={6} />}>
        {(m) => (
          <View style={{ gap: space.lg }}>
            {m.categories.map((cat) => {
              const shown = cat.items.filter((i) => !vegOnly || i.veg);
              if (!shown.length) return null;
              return (
                <View key={cat.name} style={{ gap: space.sm }}>
                  <Text variant="heading">{cat.name}</Text>
                  {shown.map((i) => (
                    <Card key={i.id}>
                      <Row style={{ justifyContent: 'space-between' }}>
                        <View style={{ flex: 1, gap: space.xs }}>
                          <Text variant="label">{`${i.veg ? '🟢 ' : '🔴 '}${i.name}`}</Text>
                          <Text variant="caption" muted>{`${money(i.priceCents)} · ${i.prepMin} min${i.allergens.length ? ` · contains ${i.allergens.join(', ')}` : ''}`}</Text>
                        </View>
                        {cart[i.id] ? (
                          <Row gap={space.xs}>
                            <Button title="−" variant="secondary" onPress={() => add(i.id, -1)} accessibilityHint={`Remove one ${i.name}`} />
                            <Text variant="label" accessibilityRole={undefined}>{String(cart[i.id])}</Text>
                            <Button title="+" variant="secondary" onPress={() => add(i.id, 1)} accessibilityHint={`Add one more ${i.name}`} />
                          </Row>
                        ) : (
                          <Button title="Add" variant="secondary" onPress={() => add(i.id, 1)} accessibilityHint={`Add ${i.name} to your order`} />
                        )}
                      </Row>
                    </Card>
                  ))}
                </View>
              );
            })}
          </View>
        )}
      </QueryView>
      {count > 0 ? <Button title={`Review order · ${count} item${count > 1 ? 's' : ''} · ${money(total)}`} onPress={() => setCheckout(true)} /> : null}
      <BottomSheet visible={checkout} onClose={() => setCheckout(false)} title="Your order">
        {lines.map(([id, q]) => (
          <Row key={id} style={{ justifyContent: 'space-between' }}>
            <Text>{`${q} × ${items.get(id)?.name}`}</Text>
            <Text>{money((items.get(id)?.priceCents ?? 0) * q)}</Text>
          </Row>
        ))}
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="label">Total</Text>
          <Text variant="label">{money(total)}</Text>
        </Row>
        <Text variant="label">Pickup</Text>
        <Row wrap>{PICKUP.map((p) => <Chip key={p.min} label={p.label} selected={pickupMin === p.min} onPress={() => setPickupMin(p.min)} />)}</Row>
        {place.error ? <Text color={colors.danger}>{errorMessage(place.error)}</Text> : null}
        <Button title={`Place order · ${money(total)}`} onPress={() => place.mutate()} loading={place.isPending} />
      </BottomSheet>
    </Screen>
  );
}

/** Live tracker: socket order room + polling fallback; pickup QR once ready. */
export function OrderScreen({ orderId }: { orderId: string }) {
  const { api, bus, notify } = useShell();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const key = ['dining', 'order', orderId];
  const q = useApiQuery<OrderView>(key, () => api.GET('/dining/orders/{id}', { params: { path: { id: orderId } } }) as never, { refetchInterval: 20_000 });
  const [paid, setPaid] = useState(false);
  useLiveEvent<{ orderId?: string; status?: OrderView['status']; pickupWindow?: number | null }>(
    'order.status',
    useCallback(
      (m) => {
        if (m.orderId !== orderId || !m.status) return;
        qc.setQueryData<OrderView>(key, (o) => o && { ...o, status: m.status!, pickupWindow: m.pickupWindow ?? o.pickupWindow });
        if (m.status === 'READY') {
          bus.emit('order:ready', { orderId, pickupWindow: m.pickupWindow ?? null });
          notify({ title: 'Your tray is ready', body: m.pickupWindow ? `Window ${m.pickupWindow}` : undefined, tone: 'success' });
        }
      },
      [orderId, qc, bus, notify],
    ),
    `order:${orderId}`,
  );
  return (
    <Screen maxWidth={560}>
      <QueryView query={q} skeleton={<Skeleton height={100} count={3} />}>
        {(o) => (
          <>
            <Text variant="title">{STEP_LABEL[o.status]}</Text>
            <View accessibilityRole="progressbar" accessibilityLabel={`Order status: ${STEP_LABEL[o.status]}`} style={{ gap: space.sm }}>
              {STEPS.map((s, i) => {
                const done = STEPS.indexOf(o.status) >= i;
                return (
                  <Row key={s}>
                    <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: done ? colors.success : colors.border }} />
                    <Text variant={done ? 'label' : 'body'} muted={!done}>{STEP_LABEL[s]}</Text>
                  </Row>
                );
              })}
            </View>
            {o.status === 'READY' ? (
              <Card>
                <Text variant="heading">{o.pickupWindow ? `Go to window ${o.pickupWindow}` : 'Go to the pickup counter'}</Text>
                {o.qrToken ? <QRCode value={o.qrToken} size={220} label="Pickup code" /> : null}
              </Card>
            ) : null}
            <Card>
              {o.items.map((i) => (
                <Row key={i.name} style={{ justifyContent: 'space-between' }}>
                  <Text>{`${i.qty} × ${i.name}`}</Text>
                  <Text>{money(i.qty * i.unitCents)}</Text>
                </Row>
              ))}
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="label">Total</Text>
                <Text variant="label">{money(o.totalCents)}</Text>
              </Row>
            </Card>
            {o.status !== 'CANCELLED' && o.status !== 'PICKED_UP' ? (
              <Card>
                <Text variant="label">Payment</Text>
                {paid ? <StatusPill label="Paid" tone="success" /> : <CardCheckout orderId={o.id} onPaid={() => setPaid(true)} />}
              </Card>
            ) : null}
            {o.status === 'CANCELLED' ? <EmptyState title="This order was cancelled" /> : null}
          </>
        )}
      </QueryView>
    </Screen>
  );
}
