import { RealtimeEvents } from '@parkpal/contracts';
import { useOps } from '@parkpal/shell-sdk';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

/** Ops screens refetch when the park changes: waits, ride status (CDC) and kitchen orders (CDC, "ops" room). */
export function useOpsLive() {
  const { socket } = useOps();
  const qc = useQueryClient();
  useEffect(() => {
    if (!socket) return;
    const rides = () => void qc.invalidateQueries({ queryKey: ['ops', 'park'] });
    const orders = () => void qc.invalidateQueries({ queryKey: ['ops', 'orders'] });
    socket.on(RealtimeEvents.WAIT_UPDATED, rides);
    socket.on(RealtimeEvents.RIDE_STATUS, rides);
    socket.on(RealtimeEvents.ORDER_STATUS, orders);
    return () => {
      socket.off(RealtimeEvents.WAIT_UPDATED, rides);
      socket.off(RealtimeEvents.RIDE_STATUS, rides);
      socket.off(RealtimeEvents.ORDER_STATUS, orders);
    };
  }, [socket, qc]);
}
