import { MenuScreen } from '@parkpal/mfe-dining';
import { useLocalSearchParams } from 'expo-router';
import { Mfe } from '../../shell/MfeBoundary';
export default function Cafe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Mfe name="dining"><MenuScreen cafeId={id} /></Mfe>;
}
