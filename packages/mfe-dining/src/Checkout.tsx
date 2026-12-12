import { Text } from '@parkpal/ui';

/**
 * Native: card payment needs @stripe/stripe-react-native, which requires a development build (not Expo Go).
 * shortcut: native guests pay at pickup; add the Stripe native sheet with an EAS dev build.
 */
export function CardCheckout(_p: { orderId: string; onPaid: () => void }) {
  return <Text muted>Pay at the pickup window by card, UPI or cash.</Text>;
}
