import { createOpsClient } from '@parkpal/api-client';
import {
  createAuth,
  errorMessage,
  OpsContext,
  type OpsContextValue,
  type StaffRole,
  type Toast,
} from '@parkpal/shell-sdk';
import {
  Button,
  Card,
  EmptyState,
  Row,
  Screen,
  Skeleton,
  Text,
  TextField,
  useTheme,
} from '@parkpal/ui';
import { useEffect, useMemo, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { MfeSlot } from './MfeSlot';
import { remoteScreen } from './remotes';

const OPS_BFF_URL = process.env.OPS_BFF_URL;
const KEY = 'parkpal.ops.refresh';
const opsAuth = createAuth(OPS_BFF_URL, {
  get: async () => sessionStorage.getItem(KEY),
  set: async (v) => sessionStorage.setItem(KEY, v),
  clear: async () => sessionStorage.removeItem(KEY),
});
const OpsConsole = remoteScreen('mfe_ops', 'OpsConsole');

/** Role from the access token, for choosing what to show. The Ops BFF checks it again on every call. */
const roleOf = (token: string | null): string | null => {
  try {
    return token
      ? ((
          JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as {
            role?: string;
          }
        ).role ?? null)
      : null;
  } catch {
    return null;
  }
};

export function OpsHost({ notify }: { notify: (t: Toast) => void }) {
  const [status, setStatus] = useState<'checking' | 'signedOut' | 'signedIn'>('checking');
  const [socket, setSocket] = useState<Socket | null>(null);
  const api = useMemo(
    () =>
      createOpsClient({
        baseUrl: OPS_BFF_URL,
        getToken: opsAuth.authState.token,
        fetch: opsAuth.authedFetch,
      }),
    [],
  );

  useEffect(() => {
    void opsAuth.authState.refresh().then((ok) => setStatus(ok ? 'signedIn' : 'signedOut'));
    return opsAuth.authState.subscribe((v) => setStatus(v ? 'signedIn' : 'signedOut'));
  }, []);
  useEffect(() => {
    if (status !== 'signedIn') return;
    const s = io(OPS_BFF_URL, {
      path: '/rt',
      transports: ['websocket'],
      auth: (cb) => cb({ token: opsAuth.authState.token() }),
    });
    s.on('connect_error', (e) => {
      if (e.message === 'UNAUTHENTICATED') void opsAuth.authState.refresh();
    });
    setSocket(s);
    return () => {
      s.close();
      setSocket(null);
    };
  }, [status]);

  if (status === 'checking')
    return (
      <Screen>
        <Skeleton />
      </Screen>
    );
  if (status === 'signedOut') return <StaffLogin />;
  const role = roleOf(opsAuth.authState.token());
  if (role !== 'staff' && role !== 'kitchen' && role !== 'admin')
    return (
      <Screen>
        <EmptyState
          title="Staff only"
          body="This account can't open the operations console."
          action={{ title: 'Sign out', onPress: () => void opsAuth.authState.signOut() }}
        />
      </Screen>
    );
  const value: OpsContextValue = {
    api,
    socket: socket as unknown as OpsContextValue['socket'],
    role: role as StaffRole,
    notify,
  };
  return (
    <OpsContext.Provider value={value}>
      <MfeSlot name="mfe_ops">
        <OpsConsole />
      </MfeSlot>
      <Row style={{ padding: 16 }}>
        <Button
          title="Sign out of ops"
          variant="ghost"
          onPress={() => void opsAuth.authState.signOut()}
        />
      </Row>
    </OpsContext.Provider>
  );
}

function StaffLogin() {
  const { colors } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${OPS_BFF_URL}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok)
        throw new Error(
          res.status === 429
            ? 'Too many attempts. Wait a minute and try again.'
            : 'Email or password is wrong.',
        );
      await opsAuth.authState.accept(await res.json());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen maxWidth={420}>
      <Text variant="title">Park operations</Text>
      <Text muted>Staff and kitchen sign-in.</Text>
      <Card>
        <TextField
          label="Staff email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoComplete="email"
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          secure
          autoComplete="current-password"
        />
        {error ? <Text color={colors.danger}>{error}</Text> : null}
        <Row>
          <Button
            title="Sign in"
            onPress={() => void submit()}
            loading={busy}
            disabled={!email || !password}
          />
        </Row>
      </Card>
    </Screen>
  );
}
