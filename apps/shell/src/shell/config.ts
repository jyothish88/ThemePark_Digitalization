import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { MfeName } from '@parkpal/shell-sdk';

/**
 * BFF address. EXPO_PUBLIC_BFF_URL wins; otherwise the dev machine that serves the bundle (so a phone on
 * the same Wi-Fi reaches it), with the Android emulator's alias as a fallback.
 */
function bffUrl(): string {
  if (process.env.EXPO_PUBLIC_BFF_URL) return process.env.EXPO_PUBLIC_BFF_URL;
  if (Platform.OS === 'web') return 'http://localhost:4000';
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? (Platform.OS === 'android' ? '10.0.2.2' : 'localhost')}:4000`;
}
export const BFF_URL = bffUrl();

/** Feature flags per MFE (guide C2 rule 6): EXPO_PUBLIC_MFE_OFF=dining,pass turns MFEs off. */
const off = new Set((process.env.EXPO_PUBLIC_MFE_OFF ?? '').split(',').map((s: string) => s.trim()));
export const FLAGS: Record<MfeName, boolean> = { wait: !off.has('wait'), pass: !off.has('pass'), dining: !off.has('dining') };
