import type { NotificationPrefs } from '@parkpal/contracts';
import { errorMessage, unwrap, useShell } from '@parkpal/shell-sdk';
import { Button, Card, Row, Screen, Text, useTheme } from '@parkpal/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch } from 'react-native';
import { authState } from '../../shell/auth';

const PREFS: [keyof NotificationPrefs, string][] = [
  ['passWindow', 'My pass window opens or moves'],
  ['rideStatus', 'A ride I have a pass for pauses'],
  ['orderReady', 'My food is ready'],
];

export default function Profile() {
  const { me, api, refreshMe } = useShell();
  const { colors } = useTheme();
  const [error, setError] = useState<string | null>(null);
  if (!me) return null;
  const setPref = async (k: keyof NotificationPrefs, v: boolean) => {
    try {
      await unwrap(api.PUT('/me/notifications', { body: { ...me.notificationPrefs, [k]: v } }));
      await refreshMe();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Screen>
      <Text variant="title">{me.displayName}</Text>
      <Text muted>{me.email}</Text>
      <Card>
        <Text variant="heading">Tickets</Text>
        {me.tickets.length ? me.tickets.map((t) => <Text key={t.id}>{`${t.code} · ${t.parkDate} · ${t.partySize} guests · ${t.status.toLowerCase()}`}</Text>) : <Text muted>No ticket linked.</Text>}
        <Button title="Link a ticket" variant="secondary" onPress={() => router.push('/onboarding/ticket')} />
      </Card>
      <Card>
        <Text variant="heading">Family</Text>
        {me.family.map((f) => <Text key={f.id}>{`${f.name} · ${f.heightCm} cm`}</Text>)}
        <Button title="Edit family" variant="secondary" onPress={() => router.push('/onboarding/family')} />
      </Card>
      <Card>
        <Text variant="heading">Phone notifications</Text>
        {PREFS.map(([k, label]) => (
          <Row key={k} style={{ justifyContent: 'space-between', minHeight: 44 }}>
            <Text style={{ flex: 1 }}>{label}</Text>
            <Switch accessibilityLabel={label} value={me.notificationPrefs[k]} onValueChange={(v) => void setPref(k, v)} />
          </Row>
        ))}
        {error ? <Text color={colors.danger}>{error}</Text> : null}
      </Card>
      <Button title="Sign out" variant="secondary" onPress={() => void authState.signOut().then(() => router.replace('/welcome'))} />
    </Screen>
  );
}
