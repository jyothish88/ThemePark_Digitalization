import type { createGuestClient, createOpsClient } from '@parkpal/api-client';
import type { Me } from '@parkpal/contracts';
import { createContext, useContext, useEffect } from 'react';
import type { Bus } from './bus';

export type GuestApi = ReturnType<typeof createGuestClient>;
export type MfeName = 'wait' | 'pass' | 'dining';

/** Minimal socket surface the MFEs may use (socket.io-client compatible). */
export interface LiveSocket {
  on(event: string, handler: (msg: never) => void): unknown;
  off(event: string, handler: (msg: never) => void): unknown;
  emit(event: string, ...args: unknown[]): unknown;
}

export interface Toast {
  title: string;
  body?: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
}

/**
 * The only shared state between the shell and the MFEs (guide C2 rule 2).
 * MFEs never import each other or the shell: they navigate by URL and signal via the bus.
 */
export interface ShellContextValue {
  me: Me | null;
  api: GuestApi;
  socket: LiveSocket | null;
  bus: Bus;
  flags: Record<MfeName, boolean>;
  /** Deep-link navigation, e.g. navigate('/passes/book?ride=sky-drop'). */
  navigate: (href: string) => void;
  notify: (t: Toast) => void;
  refreshMe: () => Promise<void>;
}

export const ShellContext = createContext<ShellContextValue | null>(null);

export function useShell(): ShellContextValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error('useShell must be used inside the shell');
  return ctx;
}

/** Subscribe to a live socket event while the component is mounted. */
export function useLiveEvent<T>(event: string, handler: (msg: T) => void, room?: string) {
  const { socket } = useShell();
  useEffect(() => {
    if (!socket) return;
    const h = handler as (msg: never) => void;
    socket.on(event, h);
    if (room) socket.emit('subscribe', room);
    return () => {
      socket.off(event, h);
      if (room) socket.emit('unsubscribe', room);
    };
  }, [socket, event, room, handler]);
}

export type OpsApi = ReturnType<typeof createOpsClient>;
export type StaffRole = 'staff' | 'kitchen' | 'admin';

/** What the ops console gets from its host: the Ops BFF client, the ops socket room and the signed-in role. */
export interface OpsContextValue {
  api: OpsApi;
  socket: LiveSocket | null;
  role: StaffRole;
  notify: (t: Toast) => void;
}

export const OpsContext = createContext<OpsContextValue | null>(null);

export function useOps(): OpsContextValue {
  const ctx = useContext(OpsContext);
  if (!ctx) throw new Error('useOps must be used inside the ops host');
  return ctx;
}
