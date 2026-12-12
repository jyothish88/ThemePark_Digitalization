import { PassQrScreen } from '@parkpal/mfe-pass';
import { useLocalSearchParams } from 'expo-router';
import { Mfe } from '../../../shell/MfeBoundary';
export default function PassQr() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Mfe name="pass"><PassQrScreen passId={id} /></Mfe>;
}
