import { BusEvents } from '@parkpal/contracts';

/** Cross-MFE signals (guide C2 rule 3). Payloads are typed per event. */
export interface BusPayloads {
  [BusEvents.PASS_BOOKED]: { passId: string; rideId: string };
  [BusEvents.ORDER_READY]: { orderId: string; pickupWindow: number | null };
  [BusEvents.RIDE_PAUSED]: { rideId: string; reason: string | null };
}
type Name = keyof BusPayloads;
type Handler<E extends Name> = (payload: BusPayloads[E]) => void;

export function createBus() {
  const handlers = new Map<Name, Set<Handler<never>>>();
  return {
    emit<E extends Name>(event: E, payload: BusPayloads[E]) {
      for (const h of handlers.get(event) ?? []) (h as Handler<E>)(payload);
    },
    /** Returns an unsubscribe function (use as a useEffect cleanup). */
    on<E extends Name>(event: E, handler: Handler<E>) {
      const set = handlers.get(event) ?? new Set();
      set.add(handler as Handler<never>);
      handlers.set(event, set);
      return () => void set.delete(handler as Handler<never>);
    },
  };
}
export type Bus = ReturnType<typeof createBus>;
