import { useShell } from '@parkpal/shell-sdk';
import { Screen, Skeleton } from '@parkpal/ui';
import { Redirect } from 'expo-router';
import { useAuthStatus } from '../shell/ShellProvider';

/** Splash: decide between welcome, onboarding and the app. */
export default function Index() {
  const status = useAuthStatus();
  const { me } = useShell();
  if (status === 'checking' || (status === 'signedIn' && !me)) return <Screen><Skeleton count={4} /></Screen>;
  if (status === 'signedOut') return <Redirect href="/welcome" />;
  if (!me!.tickets.length) return <Redirect href="/onboarding/ticket" />;
  return <Redirect href="/explore" />;
}
