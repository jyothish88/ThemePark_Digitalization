import { RideDetailScreen } from '@parkpal/mfe-wait';
import { useLocalSearchParams } from 'expo-router';
import { Mfe } from '../../shell/MfeBoundary';
export default function Ride() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Mfe name="wait"><RideDetailScreen rideId={id} /></Mfe>;
}
