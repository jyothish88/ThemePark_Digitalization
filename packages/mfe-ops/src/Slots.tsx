import type { Slot } from '@parkpal/contracts';
import { errorMessage, unwrap, useApiQuery, useOps } from '@parkpal/shell-sdk';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  QueryView,
  Row,
  space,
  Text,
  TextField,
  useTheme,
} from '@parkpal/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import type { OpsRide } from './types';

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function SlotsEditor() {
  const { api } = useOps();
  const rides = useApiQuery<OpsRide[]>(
    ['ops', 'park', 'rides'],
    () => api.GET('/ops/rides') as never,
  );
  const [rideId, setRideId] = useState<string | null>(null);
  const slots = useApiQuery<Slot[]>(
    ['ops', 'slots', rideId],
    () => api.GET('/ops/slots', { params: { query: { rideId: rideId! } } }) as never,
    { enabled: !!rideId },
  );
  return (
    <View style={{ gap: space.lg }}>
      <Text muted>
        Pick a ride, then change how many virtual-pass places each return window has.
      </Text>
      <Row wrap>
        {(rides.data ?? []).map((r) => (
          <Chip
            key={r.id}
            label={r.name}
            selected={rideId === r.id}
            onPress={() => setRideId(r.id)}
          />
        ))}
      </Row>
      {rideId ? (
        <QueryView
          query={slots}
          empty={(s) => s.length === 0}
          emptyState={<EmptyState title="No return windows left today" />}
        >
          {(list) => (
            <View style={{ gap: space.sm }}>
              {list.map((s) => (
                <SlotRow key={s.id} slot={s} />
              ))}
            </View>
          )}
        </QueryView>
      ) : null}
    </View>
  );
}

function SlotRow({ slot }: { slot: Slot }) {
  const { api, notify } = useOps();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const booked = slot.capacity - slot.remaining;
  const [value, setValue] = useState(String(slot.capacity));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Number(value);
  const valid = Number.isInteger(n) && n >= booked && n <= 5000;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await unwrap(
        api.PUT('/ops/slots/{id}', { params: { path: { id: slot.id } }, body: { capacity: n } }),
      );
      await qc.invalidateQueries({ queryKey: ['ops', 'slots'] });
      notify({ title: `Window ${time(slot.windowStart)} now has ${n} places`, tone: 'success' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }} gap={space.md}>
        <View style={{ minWidth: 140 }}>
          <Text variant="label">{`${time(slot.windowStart)}–${time(slot.windowEnd)}`}</Text>
          <Text variant="caption" muted>{`${booked} booked · ${slot.remaining} free`}</Text>
        </View>
        <View style={{ width: 140 }}>
          <TextField
            label="Capacity"
            value={value}
            onChangeText={(t) => setValue(t.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            error={value && !valid ? `At least ${booked}` : null}
          />
        </View>
        <Button
          title="Save"
          variant="secondary"
          onPress={() => void save()}
          loading={busy}
          disabled={!valid || n === slot.capacity}
        />
      </Row>
      {error ? <Text color={colors.danger}>{error}</Text> : null}
    </Card>
  );
}
