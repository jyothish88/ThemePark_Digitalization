import { useShell, useLiveEvent } from '@parkpal/shell-sdk';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { HOME_KEY, type ExploreHome } from './types';

/** Patches the cached home data as waits and statuses stream in, so the map and list update without refetching. */
export function useLiveWaits() {
  const qc = useQueryClient();
  const { bus } = useShell();
  const patch = useCallback(
    (rideId: string, change: (r: ExploreHome['rides'][number]) => ExploreHome['rides'][number]) =>
      qc.setQueryData<ExploreHome>(HOME_KEY, (old) => old && { ...old, rides: old.rides.map((r) => (r.id === rideId ? change(r) : r)) }),
    [qc],
  );
  useLiveEvent<{ rideId: string; waitMin: number }>(
    'wait.updated',
    useCallback((w) => patch(w.rideId, (r) => (r.status === 'OPEN' ? { ...r, waitMin: w.waitMin } : r)), [patch]),
  );
  useLiveEvent<{ rideId: string; status: 'OPEN' | 'PAUSED' | 'CLOSED'; reason: string | null }>(
    'ride.status',
    useCallback(
      (s) => {
        patch(s.rideId, (r) => ({ ...r, status: s.status, waitMin: s.status === 'OPEN' ? r.waitMin : null }));
        if (s.status === 'PAUSED') bus.emit('ride:paused', { rideId: s.rideId, reason: s.reason });
      },
      [patch, bus],
    ),
  );
}
