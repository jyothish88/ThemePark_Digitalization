import { BookPassScreen } from '@parkpal/mfe-pass';
import { useLocalSearchParams } from 'expo-router';
import { Mfe } from '../../../shell/MfeBoundary';
export default function Book() {
  const { ride } = useLocalSearchParams<{ ride?: string }>();
  return <Mfe name="pass"><BookPassScreen rideId={ride} /></Mfe>;
}
