import { createGuestClient } from '@parkpal/api-client';
import type { Me } from '@parkpal/contracts';
import {
  createAuth,
  createBus,
  ShellContext,
  unwrap,
  type ShellContextValue,
  type Toast,
} from '@parkpal/shell-sdk';
import { radius, space, Text, useTheme } from '@parkpal/ui';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { navigate } from './router';

export const BFF_URL = process.env.BFF_URL;
const KEY = 'parkpal.web.refresh';
// shortcut: refresh token in sessionStorage (same as the Expo web build); move to an httpOnly BFF cookie for production.
export const guestAuth = createAuth(BFF_URL, {
  get: async () => sessionStorage.getItem(KEY),
  set: async (v) => sessionStorage.setItem(KEY, v),
  clear: async () => sessionStorage.removeItem(KEY),
});

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10_000 } },
});
const FLAGS = { wait: true, pass: true, dining: true };

export type Status = 'checking' | 'signedOut' | 'signedIn';

/** The web host's side of the shell contract: same ShellContext the Expo shell provides. */
export function HostProvider({ children }: { children: (status: Status) => ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <HostState>{children}</HostState>
    </QueryClientProvider>
  );
}

function HostState({ children }: { children: (status: Status) => ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>('checking');
  const [socket, setSocket] = useState<Socket | null>(null);
  const [toasts, setToasts] = useState<(Toast & { id: number })[]>([]);
  const bus = useMemo(createBus, []);
  const api = useMemo(
    () =>
      createGuestClient({
        baseUrl: BFF_URL,
        getToken: guestAuth.authState.token,
        fetch: guestAuth.authedFetch,
      }),
    [],
  );

  useEffect(() => {
    void guestAuth.authState.refresh().then((ok) => setStatus(ok ? 'signedIn' : 'signedOut'));
    return guestAuth.authState.subscribe((v) => {
      setStatus(v ? 'signedIn' : 'signedOut');
      if (!v) qc.clear();
    });
  }, [qc]);

  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => unwrap<Me>(api.GET('/me') as never),
    enabled: status === 'signedIn',
  });

  useEffect(() => {
    if (status !== 'signedIn') return;
    const s = io(BFF_URL, {
      path: '/rt',
      transports: ['websocket'],
      auth: (cb) => cb({ token: guestAuth.authState.token() }),
    });
    s.on('connect_error', (e) => {
      if (e.message === 'UNAUTHENTICATED') void guestAuth.authState.refresh();
    });
    setSocket(s);
    return () => {
      s.close();
      setSocket(null);
    };
  }, [status]);

  const notify = useCallback((t: Toast) => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 5000);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const h = (n: { title: string; body: string; type: string }) =>
      notify({ title: n.title, body: n.body, tone: n.type === 'RIDE_PAUSED' ? 'warning' : 'info' });
    socket.on('notification', h);
    return () => void socket.off('notification', h);
  }, [socket, notify]);

  const value = useMemo<ShellContextValue>(
    () => ({
      me: me.data ?? null,
      api,
      socket: socket as unknown as ShellContextValue['socket'],
      bus,
      flags: FLAGS,
      notify,
      navigate,
      refreshMe: async () => void (await me.refetch()),
    }),
    [me.data, me.refetch, api, socket, bus, notify],
  );

  return (
    <ShellContext.Provider value={value}>
      {children(status)}
      <Toasts
        toasts={toasts}
        onDismiss={(id) => setToasts((ts) => ts.filter((t) => t.id !== id))}
      />
    </ShellContext.Provider>
  );
}

function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: (Toast & { id: number })[];
  onDismiss: (id: number) => void;
}) {
  const { colors } = useTheme();
  if (!toasts.length) return null;
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'fixed' as 'absolute',
        top: space.xl,
        left: 0,
        right: 0,
        alignItems: 'center',
        gap: space.sm,
      }}
    >
      {toasts.map((t) => (
        <Pressable
          key={t.id}
          accessibilityRole="alert"
          onPress={() => onDismiss(t.id)}
          style={{
            width: '92%',
            maxWidth: 480,
            backgroundColor: colors.surface,
            borderRadius: radius.lg,
            padding: space.lg,
            borderLeftWidth: 6,
            borderLeftColor: colors.primary,
          }}
        >
          <Text variant="label">{t.title}</Text>
          {t.body ? <Text muted>{t.body}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}
