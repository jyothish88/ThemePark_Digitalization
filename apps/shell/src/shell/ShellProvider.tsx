import { createGuestClient } from '@parkpal/api-client';
import type { Me } from '@parkpal/contracts';
import { createBus, ShellContext, unwrap, type ShellContextValue, type Toast } from '@parkpal/shell-sdk';
import { Row, Text, space, radius, useTheme } from '@parkpal/ui';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { authedFetch, authState } from './auth';
import { BFF_URL, FLAGS } from './config';
import { registerPush } from './push';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 10_000 } } });

export function ShellProvider({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ShellState>{children}</ShellState>
    </QueryClientProvider>
  );
}

export type AuthStatus = 'checking' | 'signedOut' | 'signedIn';

function ShellState({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(true);
  const [toasts, setToasts] = useState<(Toast & { id: number })[]>([]);
  const bus = useMemo(createBus, []);
  const api = useMemo(() => createGuestClient({ baseUrl: BFF_URL, getToken: authState.token, client: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : undefined, fetch: authedFetch }), []);

  // Restore the session once at start, then follow sign-in/out.
  useEffect(() => {
    void authState.refresh().then((ok) => setStatus(ok ? 'signedIn' : 'signedOut'));
    return authState.subscribe((v) => {
      setStatus(v ? 'signedIn' : 'signedOut');
      if (!v) qc.clear();
    });
  }, [qc]);

  const me = useQuery({ queryKey: ['me'], queryFn: () => unwrap<Me>(api.GET('/me') as never), enabled: status === 'signedIn' });

  // One socket per signed-in session; the token is re-read on every reconnect.
  useEffect(() => {
    if (status !== 'signedIn') return;
    const s = io(BFF_URL, { path: '/rt', transports: ['websocket'], auth: (cb) => cb({ token: authState.token() }) });
    let downTimer: ReturnType<typeof setTimeout> | undefined;
    s.on('connect', () => { clearTimeout(downTimer); setConnected(true); });
    s.on('disconnect', () => { downTimer = setTimeout(() => setConnected(false), 3000); });
    s.on('connect_error', (e) => { if (e.message === 'UNAUTHENTICATED') void authState.refresh(); });
    setSocket(s);
    return () => {
      clearTimeout(downTimer);
      s.close();
      setSocket(null);
    };
  }, [status]);

  const notify = useCallback((t: Toast) => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 5000);
  }, []);

  // Server notifications become in-app toasts; the inbox refetches.
  useEffect(() => {
    if (!socket) return;
    const h = (n: { title: string; body: string; type: string }) => {
      notify({ title: n.title, body: n.body, tone: n.type === 'RIDE_PAUSED' ? 'warning' : 'info' });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    socket.on('notification', h);
    return () => void socket.off('notification', h);
  }, [socket, notify, qc]);

  useEffect(() => {
    if (status === 'signedIn') void registerPush(api);
  }, [status, api]);

  const value = useMemo<ShellContextValue>(
    () => ({
      me: me.data ?? null, api, socket: socket as unknown as ShellContextValue['socket'], bus, flags: FLAGS, notify,
      navigate: (href) => router.push(href as never),
      refreshMe: async () => void (await me.refetch()),
    }),
    [me.data, me.refetch, api, socket, bus, notify],
  );

  return (
    <ShellContext.Provider value={value}>
      <AuthStatusContext.Provider value={status}>
        {status === 'signedIn' && !connected ? <OfflineBar /> : null}
        {children}
        <ToastHost toasts={toasts} onDismiss={(id) => setToasts((ts) => ts.filter((t) => t.id !== id))} />
      </AuthStatusContext.Provider>
    </ShellContext.Provider>
  );
}

const AuthStatusContext = createContext<AuthStatus>('checking');
export const useAuthStatus = () => useContext(AuthStatusContext);

function OfflineBar() {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: colors.waitMidBg, padding: space.sm }}>
      <Text variant="caption" color={colors.warning} style={{ textAlign: 'center' }}>Reconnecting… waits may be a little out of date.</Text>
    </View>
  );
}

function ToastHost({ toasts, onDismiss }: { toasts: (Toast & { id: number })[]; onDismiss: (id: number) => void }) {
  const { colors } = useTheme();
  if (!toasts.length) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: space.xl, left: 0, right: 0, alignItems: 'center', gap: space.sm }}>
      {toasts.map((t) => (
        <Pressable
          key={t.id}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          onPress={() => onDismiss(t.id)}
          style={{ width: '92%', maxWidth: 480, backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, borderLeftWidth: 6, borderLeftColor: { info: colors.primary, success: colors.success, warning: colors.warning, error: colors.danger }[t.tone ?? 'info'], shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, elevation: 6 }}
        >
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="label">{t.title}</Text>
          </Row>
          {t.body ? <Text muted>{t.body}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}
