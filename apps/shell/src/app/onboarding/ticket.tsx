import { errorMessage, unwrap, useShell } from '@parkpal/shell-sdk';
import { Button, Card, Screen, Text, TextField, useTheme } from '@parkpal/ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';

/** Ticket QR format printed on wristbands: PARKPAL:<ticket code>:<wristband id>. */
export const parseTicketQr = (raw: string) => {
  const m = /^PARKPAL:([A-Za-z0-9-]{3,40}):([A-Za-z0-9-]{3,40})$/.exec(raw.trim());
  return m ? { code: m[1]!, wristbandId: m[2]! } : null;
};

export default function LinkTicket() {
  const { api, me, refreshMe } = useShell();
  const { colors } = useTheme();
  const [code, setCode] = useState('');
  const [wristband, setWristband] = useState('');
  const [scan, setScan] = useState(false);
  const [perm, requestPerm] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const link = async (c = code, w = wristband) => {
    setBusy(true);
    setError(null);
    try {
      await unwrap(api.POST('/tickets/link', { body: { code: c.trim(), wristbandId: w.trim() } }));
      await refreshMe();
      router.replace('/onboarding/family');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const linked = me?.tickets[0];
  return (
    <Screen maxWidth={520}>
      <Text variant="title">Link your ticket</Text>
      <Text muted>Your ticket unlocks virtual passes for everyone in your party.</Text>
      {linked ? (
        <Card>
          <Text variant="label">{`Ticket ${linked.code}`}</Text>
          <Text>{`${linked.parkDate} · ${linked.partySize} guests`}</Text>
          <Button title="Continue" onPress={() => router.replace('/onboarding/family')} />
        </Card>
      ) : null}
      {Platform.OS !== 'web' ? (
        scan && perm?.granted ? (
          <View style={{ height: 320, borderRadius: 16, overflow: 'hidden' }}>
            <CameraView
              style={{ flex: 1 }}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => {
                const t = parseTicketQr(data);
                if (!t) return setError('That QR code isn’t a park ticket.');
                setScan(false);
                setCode(t.code);
                setWristband(t.wristbandId);
                void link(t.code, t.wristbandId);
              }}
            />
          </View>
        ) : (
          <Button title="Scan ticket or wristband QR" variant="secondary" onPress={async () => { if (!perm?.granted) await requestPerm(); setScan(true); }} />
        )
      ) : null}
      <Text variant="label">{Platform.OS === 'web' ? 'Enter the codes on your ticket' : 'Or type them in'}</Text>
      <TextField label="Ticket code" value={code} onChangeText={setCode} placeholder="e.g. WV-20261212-0001" />
      <TextField label="Wristband ID" value={wristband} onChangeText={setWristband} placeholder="e.g. WB-0001" />
      {error ? <Text color={colors.danger}>{error}</Text> : null}
      <Button title="Link ticket" onPress={() => void link()} loading={busy} disabled={!code || !wristband} />
      <Button title="Skip for now" variant="ghost" onPress={() => router.replace('/explore')} />
    </Screen>
  );
}
