import { errorMessage, unwrap, useApiQuery, useOps } from '@parkpal/shell-sdk';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  QueryView,
  Row,
  space,
  StatusPill,
  Text,
  TextField,
  useTheme,
  WaitBadge,
} from '@parkpal/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import type { OpsRide } from './types';

const REASONS = ['Weather', 'Technical', 'Maintenance', 'Evacuation'];

export function RidesTable() {
  const { api, role } = useOps();
  const rides = useApiQuery<OpsRide[]>(
    ['ops', 'park', 'rides'],
    () => api.GET('/ops/rides') as never,
  );
  const [target, setTarget] = useState<OpsRide | null>(null);
  const canEdit = role !== 'kitchen';
  return (
    <>
      <QueryView query={rides}>
        {(list) => (
          <View accessibilityRole="list" style={{ gap: space.sm }}>
            {[...list]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((r) => (
                <Card key={r.id}>
                  <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }} gap={space.md}>
                    <View style={{ flex: 1, minWidth: 160 }}>
                      <Text variant="label">{r.name}</Text>
                      <Text variant="caption" muted>
                        {r.statusReason ? `${r.category} · ${r.statusReason}` : r.category}
                      </Text>
                    </View>
                    <StatusPill
                      label={r.status.toLowerCase()}
                      tone={
                        r.status === 'OPEN'
                          ? 'success'
                          : r.status === 'PAUSED'
                            ? 'warning'
                            : 'neutral'
                      }
                    />
                    <WaitBadge waitMin={r.waitMin} status={r.status} />
                    {canEdit ? (
                      <Button
                        title={r.status === 'OPEN' ? 'Pause' : 'Reopen'}
                        variant={r.status === 'OPEN' ? 'danger' : 'secondary'}
                        onPress={() => setTarget(r)}
                        accessibilityLabel={`${r.status === 'OPEN' ? 'Pause' : 'Reopen'} ${r.name}`}
                      />
                    ) : null}
                  </Row>
                </Card>
              ))}
          </View>
        )}
      </QueryView>
      {target ? <StatusDialog ride={target} onClose={() => setTarget(null)} /> : null}
    </>
  );
}

/** Confirm a pause (with reason) or a reopen. The change reaches guests through CDC, not from here. */
function StatusDialog({ ride, onClose }: { ride: OpsRide; onClose: () => void }) {
  const { api, notify } = useOps();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const pausing = ride.status === 'OPEN';
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await unwrap(
        api.PATCH('/ops/rides/{id}/status', {
          params: { path: { id: ride.id } },
          body: { status: pausing ? 'PAUSED' : 'OPEN', reason: pausing ? reason.trim() : null },
        }),
      );
      await qc.invalidateQueries({ queryKey: ['ops', 'park'] });
      notify({ title: `${ride.name} ${pausing ? 'paused' : 'reopened'}`, tone: 'success' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={pausing ? `Pause ${ride.name}?` : `Reopen ${ride.name}?`}
    >
      {pausing ? (
        <>
          <Text muted>Guests with passes are told straight away and their windows move.</Text>
          <Row wrap>
            {REASONS.map((r) => (
              <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />
            ))}
          </Row>
          <TextField
            label="Reason"
            value={reason}
            onChangeText={(t) => setReason(t.slice(0, 40))}
            placeholder="Shown to guests"
          />
        </>
      ) : (
        <Text muted>The ride goes back on the map and starts taking passes.</Text>
      )}
      {error ? <Text color={colors.danger}>{error}</Text> : null}
      <Row gap={space.md}>
        <Button title="Cancel" variant="ghost" onPress={onClose} />
        <Button
          title={pausing ? 'Pause ride' : 'Reopen ride'}
          variant={pausing ? 'danger' : 'primary'}
          onPress={() => void submit()}
          loading={busy}
          disabled={pausing && !reason.trim()}
        />
      </Row>
    </BottomSheet>
  );
}
