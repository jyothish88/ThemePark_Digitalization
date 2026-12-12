import { errorMessage, unwrap, useShell } from '@parkpal/shell-sdk';
import { Button, Card, Chip, EmptyState, Row, Screen, Text, TextField, useTheme } from '@parkpal/ui';
import { router } from 'expo-router';
import { useState } from 'react';

const QUICK = [90, 100, 110, 120, 130, 140, 160, 180];

export default function Family() {
  const { api, me, refreshMe } = useShell();
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [height, setHeight] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cm = Number(height);
  const valid = name.trim().length > 0 && Number.isInteger(cm) && cm >= 50 && cm <= 230;

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await unwrap(api.POST('/me/family', { body: { name: name.trim(), heightCm: cm } }));
      setName('');
      setHeight('');
      await refreshMe();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    await unwrap(api.DELETE('/me/family/{id}', { params: { path: { id } } })).catch((e: unknown) => setError(errorMessage(e)));
    await refreshMe();
  };

  return (
    <Screen maxWidth={520}>
      <Text variant="title">Who’s with you?</Text>
      <Text muted>Heights let us show which rides everyone can go on.</Text>
      {me?.family.length ? (
        me.family.map((f) => (
          <Card key={f.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="label">{`${f.name} · ${f.heightCm} cm`}</Text>
              <Button title="Remove" variant="ghost" onPress={() => void remove(f.id!)} accessibilityHint={`Remove ${f.name}`} />
            </Row>
          </Card>
        ))
      ) : (
        <EmptyState title="No one added yet" body="Add yourself and anyone riding with you." />
      )}
      <Card>
        <TextField label="Name" value={name} onChangeText={setName} autoComplete="off" />
        <TextField label="Height (cm)" value={height} onChangeText={(t) => setHeight(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" />
        <Row wrap>{QUICK.map((h) => <Chip key={h} label={`${h}`} selected={cm === h} onPress={() => setHeight(String(h))} />)}</Row>
        {error ? <Text color={colors.danger}>{error}</Text> : null}
        <Button title="Add member" variant="secondary" onPress={() => void add()} loading={busy} disabled={!valid} />
      </Card>
      <Button title="Finish" onPress={() => router.replace('/explore')} />
    </Screen>
  );
}
