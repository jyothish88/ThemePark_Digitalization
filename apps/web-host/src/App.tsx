import { errorMessage, useShell } from '@parkpal/shell-sdk';
import {
  Button,
  Card,
  EmptyState,
  Row,
  Screen,
  Skeleton,
  space,
  Text,
  TextField,
  useBreakpoint,
  useTheme,
} from '@parkpal/ui';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { BFF_URL, guestAuth, HostProvider } from './HostProvider';
import { MfeSlot } from './MfeSlot';
import { OpsHost } from './OpsHost';
import { remoteScreen } from './remotes';
import { match, navigate, useLocation } from './router';

const Explore = remoteScreen('mfe_wait', 'ExploreScreen');
const RideDetail = remoteScreen<{ rideId: string }>('mfe_wait', 'RideDetailScreen');
const Passes = remoteScreen('mfe_pass', 'PassesScreen');
const BookPass = remoteScreen<{ rideId?: string }>('mfe_pass', 'BookPassScreen');
const PassQr = remoteScreen<{ passId: string }>('mfe_pass', 'PassQrScreen');
const Cafes = remoteScreen('mfe_dining', 'CafesScreen');
const Menu = remoteScreen<{ cafeId: string }>('mfe_dining', 'MenuScreen');
const Order = remoteScreen<{ orderId: string }>('mfe_dining', 'OrderScreen');

type Route = {
  pattern: string;
  remote: string;
  render: (p: Record<string, string>, q: URLSearchParams) => ReactNode;
};
const ROUTES: Route[] = [
  { pattern: '/explore', remote: 'mfe_wait', render: () => <Explore /> },
  { pattern: '/ride/:id', remote: 'mfe_wait', render: (p) => <RideDetail rideId={p.id!} /> },
  { pattern: '/passes', remote: 'mfe_pass', render: () => <Passes /> },
  {
    pattern: '/passes/book',
    remote: 'mfe_pass',
    render: (_, q) => <BookPass rideId={q.get('ride') ?? undefined} />,
  },
  { pattern: '/passes/:id', remote: 'mfe_pass', render: (p) => <PassQr passId={p.id!} /> },
  { pattern: '/dine', remote: 'mfe_dining', render: () => <Cafes /> },
  { pattern: '/cafe/:id', remote: 'mfe_dining', render: (p) => <Menu cafeId={p.id!} /> },
  { pattern: '/order/:id', remote: 'mfe_dining', render: (p) => <Order orderId={p.id!} /> },
];
const NAV = [
  ['/explore', 'Explore'],
  ['/passes', 'Passes'],
  ['/dine', 'Dine'],
] as const;

export function App() {
  // The ops console signs in against the Ops BFF, separately from the guest session.
  if (location.pathname.startsWith('/ops'))
    return <HostProvider>{() => <OpsRoute />}</HostProvider>;
  return (
    <HostProvider>
      {(status) =>
        status === 'checking' ? (
          <Screen>
            <Skeleton />
          </Screen>
        ) : status === 'signedOut' ? (
          <Login />
        ) : (
          <Guest />
        )
      }
    </HostProvider>
  );
}

function Guest() {
  const { path, query } = useLocation();
  const { sideNav } = useBreakpoint();
  const { colors } = useTheme();
  if (path === '/' || path === '/login') {
    navigate('/explore', true);
    return null;
  }
  const hit = ROUTES.map((r) => ({ r, p: match(r.pattern, path) })).find((x) => x.p);
  return (
    <View
      style={{
        flex: 1,
        minHeight: '100vh' as unknown as number,
        flexDirection: sideNav ? 'row' : 'column-reverse',
        backgroundColor: colors.bg,
      }}
    >
      <View
        accessibilityRole="navigation"
        style={{
          flexDirection: sideNav ? 'column' : 'row',
          gap: space.sm,
          padding: space.sm,
          borderColor: colors.border,
          [sideNav ? 'borderRightWidth' : 'borderTopWidth']: 1,
        }}
      >
        {NAV.map(([href, label]) => {
          const active =
            path.startsWith(href) ||
            (href === '/explore' && path.startsWith('/ride')) ||
            (href === '/dine' && /^\/(cafe|order)/.test(path));
          return (
            <Pressable
              key={href}
              accessibilityRole="link"
              accessibilityState={{ selected: active }}
              onPress={() => navigate(href)}
              style={{
                minHeight: 44,
                justifyContent: 'center',
                paddingHorizontal: space.lg,
                borderRadius: 10,
                backgroundColor: active ? colors.surface : 'transparent',
                flex: sideNav ? undefined : 1,
              }}
            >
              <Text variant="label" color={active ? colors.primary : colors.text}>
                {label}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          onPress={() => void guestAuth.authState.signOut()}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space.lg }}
        >
          <Text muted>Sign out</Text>
        </Pressable>
      </View>
      <View style={{ flex: 1 }}>
        {hit ? (
          <MfeSlot key={hit.r.remote} name={hit.r.remote}>
            {hit.r.render(hit.p!, query)}
          </MfeSlot>
        ) : (
          <Screen>
            <EmptyState title="Page not found" body="Pick a tab to carry on." />
          </Screen>
        )}
      </View>
    </View>
  );
}

function Login() {
  const { colors } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${BFF_URL}/api/v1/auth/login`, {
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
      await guestAuth.authState.accept(await res.json());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen maxWidth={420}>
      <Text variant="title">ParkPal</Text>
      <Text muted>Web edition. Sign up in the app, then sign in here.</Text>
      <Card>
        <TextField
          label="Email"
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

function OpsRoute() {
  const { notify } = useShell();
  return <OpsHost notify={notify} />;
}
