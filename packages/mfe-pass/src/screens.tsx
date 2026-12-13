import { newIdempotencyKey } from '@parkpal/api-client';
import type { ExploreHome, Pass, Slot } from '@parkpal/contracts';
import { ApiError, errorMessage, unwrap, useApiQuery, useLiveEvent, useShell } from '@parkpal/shell-sdk';
import {
  BottomSheet, Button, Card, Chip, CountdownTimer, EmptyState, QRCode, QueryView, Row, Screen, Skeleton, StatusPill, Text, WaitBadge, space, useTheme,
} from '@parkpal/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

const PASSES_KEY = ['passes'];
const ACTIVE = new Set(['BOOKED', 'CALLED']);
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const STATUS_TONE = { BOOKED: 'info', CALLED: 'success', USED: 'neutral', EXPIRED: 'neutral', CANCELLED: 'neutral' } as const;
const STATUS_LABEL = { BOOKED: 'Booked', CALLED: 'Your window is open', USED: 'Used', EXPIRED: 'Expired', CANCELLED: 'Cancelled' } as const;

/** Refetch passes whenever the server tells us one changed. */
function useLivePasses() {
  const qc = useQueryClient();
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: PASSES_KEY }), [qc]);
  useLiveEvent('pass.window.open', refresh);
  useLiveEvent('pass.extended', refresh);
}

export function PassesScreen() {
  const { api, navigate } = useShell();
  useLivePasses();
  const q = useApiQuery<Pass[]>(PASSES_KEY, () => api.GET('/passes'), { refetchInterval: 60_000 });
  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="title">My passes</Text>
        <Button title="Book a pass" onPress={() => navigate('/passes/book')} />
      </Row>
      <Text muted>Up to 3 active passes per ticket. Come back during your window and skip the line.</Text>
      <QueryView
        query={q}
        empty={(d) => d.length === 0}
        emptyState={<EmptyState title="No passes yet" body="Pick a ride and a return time. We’ll remind you when it’s time." action={{ title: 'Book your first pass', onPress: () => navigate('/passes/book') }} />}
      >
        {(passes) => (
          <View style={{ gap: space.md }}>
            {passes.map((p) => (
              <Card key={p.id} onPress={() => navigate(`/passes/${p.id}`)}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text variant="heading">{p.rideName}</Text>
                  <StatusPill label={STATUS_LABEL[p.status]} tone={STATUS_TONE[p.status]} />
                </Row>
                <Text>{`${clock(p.windowStart)}–${clock(p.windowEnd)} · party of ${p.partySize}`}</Text>
                {p.status === 'BOOKED' ? <CountdownTimer to={p.windowStart} prefix="Opens in" doneText="Your window is open" /> : null}
              </Card>
            ))}
          </View>
        )}
      </QueryView>
    </Screen>
  );
}

/** Booking stepper: 1 ride → 2 return window → 3 party size and confirm. */
export function BookPassScreen({ rideId: initialRide }: { rideId?: string }) {
  const { api, navigate, bus, me, notify } = useShell();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const [rideId, setRideId] = useState<string | null>(initialRide ?? null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const ticket = me?.tickets.find((t) => t.status === 'ACTIVE');
  const [party, setParty] = useState(Math.min(ticket?.partySize ?? 1, Math.max(1, me?.family.length ?? 1)));
  // One key per booking attempt: a retry after a network error can't book twice.
  const key = useRef(newIdempotencyKey());

  const home = useApiQuery<ExploreHome>(['explore', 'home'], () => api.GET('/explore/home'));
  const slots = useApiQuery<Slot[]>(['passes', 'slots', rideId], () => api.GET('/passes/slots', { params: { query: { rideId: rideId! } } }), { enabled: !!rideId, refetchInterval: 15_000 });
  const book = useMutation({
    mutationFn: () => unwrap(api.POST('/passes', { params: { header: { 'Idempotency-Key': key.current } }, body: { slotId: slot!.id, partySize: party } })),
    onSuccess: (pass) => {
      void qc.invalidateQueries({ queryKey: PASSES_KEY });
      void qc.invalidateQueries({ queryKey: ['explore', 'home'] });
      bus.emit('pass:booked', { passId: pass.id, rideId: pass.rideId });
      notify({ title: 'Pass booked', body: `${pass.rideName} at ${clock(pass.windowStart)}`, tone: 'success' });
      navigate(`/passes/${pass.id}`);
    },
    onError: (e) => {
      key.current = newIdempotencyKey(); // a rejected booking may be retried as a new request
      if (e instanceof ApiError && e.code === 'SLOT_FULL') void slots.refetch();
    },
  });

  if (!ticket)
    return (
      <Screen>
        <EmptyState title="Link your ticket first" body="Passes are tied to today’s park ticket." action={{ title: 'Link ticket', onPress: () => navigate('/onboarding/ticket') }} />
      </Screen>
    );
  const ride = home.data?.rides.find((r) => r.id === rideId);
  const now = Date.now();

  return (
    <Screen>
      <Text variant="title">Book a virtual pass</Text>
      <Text variant="label" muted>{`Step ${!rideId ? 1 : !slot ? 2 : 3} of 3`}</Text>

      {!rideId ? (
        <QueryView query={home}>
          {(h) => (
            <View style={{ gap: space.sm }}>
              <Text variant="heading">Which ride?</Text>
              {h.rides.filter((r) => r.status !== 'CLOSED').map((r) => (
                <Card key={r.id} onPress={() => setRideId(r.id)} accessibilityLabel={`Choose ${r.name}`}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text variant="label">{r.name}</Text>
                    <WaitBadge waitMin={r.waitMin} status={r.status} />
                  </Row>
                  {r.hasPass ? <StatusPill label="You already have a pass" tone="warning" /> : null}
                </Card>
              ))}
            </View>
          )}
        </QueryView>
      ) : !slot ? (
        <View style={{ gap: space.sm }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="heading">{`${ride?.name ?? rideId}: pick a return time`}</Text>
            <Button title="Change ride" variant="ghost" onPress={() => setRideId(null)} />
          </Row>
          <QueryView query={slots} empty={(d) => !d.some((s) => new Date(s.windowEnd).getTime() > now)} emptyState={<EmptyState title="No windows left today" body="Try another ride." action={{ title: 'Change ride', onPress: () => setRideId(null) }} />}>
            {(list) => (
              <Row wrap>
                {list.filter((s) => new Date(s.windowEnd).getTime() > now).map((s) => (
                  <Card key={s.id} onPress={s.remaining > 0 ? () => setSlot(s) : undefined} style={{ minWidth: 140, opacity: s.remaining > 0 ? 1 : 0.5 }}>
                    <Text variant="label">{`${clock(s.windowStart)}–${clock(s.windowEnd)}`}</Text>
                    <Text variant="caption" color={s.remaining < 10 ? colors.warning : colors.textMuted}>{s.remaining > 0 ? `${s.remaining} left` : 'Full'}</Text>
                  </Card>
                ))}
              </Row>
            )}
          </QueryView>
        </View>
      ) : (
        <Card>
          <Text variant="heading">{ride?.name ?? rideId}</Text>
          <Text>{`Return ${clock(slot.windowStart)}–${clock(slot.windowEnd)}`}</Text>
          <Text variant="label">How many people?</Text>
          <Row wrap>
            {Array.from({ length: ticket.partySize }, (_, i) => i + 1).map((n) => <Chip key={n} label={String(n)} selected={party === n} onPress={() => setParty(n)} />)}
          </Row>
          {ride?.cannotRide.length ? <Text color={colors.warning}>{`Note: ${ride.cannotRide.join(', ')} ${ride.cannotRide.length > 1 ? 'are' : 'is'} under ${ride.minHeightCm} cm.`}</Text> : null}
          {book.error ? <Text color={colors.danger} accessibilityRole={undefined}>{errorMessage(book.error)}</Text> : null}
          <Row wrap>
            <Button title="Confirm pass" onPress={() => book.mutate()} loading={book.isPending} />
            {book.error instanceof ApiError && book.error.code === 'PASS_LIMIT_REACHED' ? (
              <Button title="My passes" variant="ghost" onPress={() => navigate('/passes')} />
            ) : (
              <Button title="Back" variant="ghost" onPress={() => setSlot(null)} />
            )}
          </Row>
        </Card>
      )}
    </Screen>
  );
}

/** Fullscreen QR for the ride entrance, with countdown and cancel. */
export function PassQrScreen({ passId }: { passId: string }) {
  const { api, navigate, notify } = useShell();
  const qc = useQueryClient();
  useLivePasses();
  const passes = useApiQuery<Pass[]>(PASSES_KEY, () => api.GET('/passes'));
  const qr = useApiQuery<{ token: string; status: string }>(['passes', passId, 'qr'], () => api.GET('/passes/{id}/qr', { params: { path: { id: passId } } }));
  const [confirm, setConfirm] = useState(false);
  const cancel = useMutation({
    mutationFn: () => unwrap(api.DELETE('/passes/{id}', { params: { path: { id: passId } } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PASSES_KEY });
      void qc.invalidateQueries({ queryKey: ['explore', 'home'] });
      notify({ title: 'Pass cancelled', body: 'Your places went back to other guests.' });
      navigate('/passes');
    },
  });
  const pass = passes.data?.find((p) => p.id === passId);
  if (passes.isPending || qr.isPending) return <Screen><Skeleton height={320} count={1} /></Screen>;
  if (!pass || qr.error) return <Screen><EmptyState title="Pass not found" action={{ title: 'My passes', onPress: () => navigate('/passes') }} /></Screen>;
  const active = ACTIVE.has(pass.status);
  return (
    <Screen maxWidth={520}>
      <View style={{ alignItems: 'center', gap: space.md }}>
        <Text variant="title">{pass.rideName}</Text>
        <StatusPill label={STATUS_LABEL[pass.status]} tone={STATUS_TONE[pass.status]} />
        <Text variant="heading">{`${clock(pass.windowStart)}–${clock(pass.windowEnd)}`}</Text>
        {pass.status === 'BOOKED' ? <CountdownTimer to={pass.windowStart} prefix="Opens in" doneText="Your window is open" /> : null}
        {pass.status === 'CALLED' ? <CountdownTimer to={pass.windowEnd} prefix="Closes in" doneText="Window closed" /> : null}
        {active && qr.data ? <QRCode value={qr.data.token} size={260} label={`Entry code for ${pass.rideName}, party of ${pass.partySize}`} /> : <Text muted>This pass can no longer be used.</Text>}
        <Text muted>{`Party of ${pass.partySize}. Show this at the ride’s pass entrance.`}</Text>
        {active ? <Button title="Cancel pass" variant="danger" onPress={() => setConfirm(true)} /> : null}
      </View>
      <BottomSheet visible={confirm} onClose={() => setConfirm(false)} title="Cancel this pass?">
        <Text>{`Your ${pass.partySize} place${pass.partySize > 1 ? 's' : ''} on ${pass.rideName} go back to other guests. This can’t be undone.`}</Text>
        {cancel.error ? <Text>{errorMessage(cancel.error)}</Text> : null}
        <Button title="Yes, cancel pass" variant="danger" loading={cancel.isPending} onPress={() => cancel.mutate()} />
      </BottomSheet>
    </Screen>
  );
}
