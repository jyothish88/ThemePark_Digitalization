import { OrderScreen } from '@parkpal/mfe-dining';
import { useLocalSearchParams } from 'expo-router';
import { Mfe } from '../../shell/MfeBoundary';
export default function Order() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Mfe name="dining"><OrderScreen orderId={id} /></Mfe>;
}
