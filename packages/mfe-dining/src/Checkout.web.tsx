import { errorMessage, unwrap, useShell } from '@parkpal/shell-sdk';
import { Button, Text, space } from '@parkpal/ui';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { money } from './types';

const KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = KEY ? loadStripe(KEY) : null;

/** Web: Stripe Elements in test mode. The amount comes from the server, never from the cart. */
export function CardCheckout({ orderId, onPaid }: { orderId: string; onPaid: () => void }) {
  const { api } = useShell();
  const [intent, setIntent] = useState<{ clientSecret: string; amountCents: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!stripePromise) return;
    unwrap(api.POST('/dining/payments/intent', { body: { orderId } })).then(setIntent, (e: unknown) => setError(errorMessage(e)));
  }, [api, orderId]);
  if (!stripePromise) return <Text muted>Card payments are not set up. Pay at the pickup window.</Text>;
  if (error) return <Text muted>{`${error} You can pay at the pickup window.`}</Text>;
  if (!intent) return <Text muted>Preparing secure payment…</Text>;
  return (
    <Elements stripe={stripePromise} options={{ clientSecret: intent.clientSecret }}>
      <PayForm amountCents={intent.amountCents} onPaid={onPaid} />
    </Elements>
  );
}

function PayForm({ amountCents, onPaid }: { amountCents: number; onPaid: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pay = async () => {
    if (!stripe || !elements) return;
    setBusy(true);
    const r = await stripe.confirmPayment({ elements, redirect: 'if_required' });
    setBusy(false);
    if (r.error) setError(r.error.message ?? 'Payment failed');
    else onPaid();
  };
  return (
    <View style={{ gap: space.md }}>
      <PaymentElement />
      {error ? <Text>{error}</Text> : null}
      <Button title={`Pay ${money(amountCents)}`} onPress={() => void pay()} loading={busy} disabled={!stripe} />
    </View>
  );
}
