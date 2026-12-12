import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'parkpal.refresh';

/**
 * Refresh token: Keychain/Keystore on native. On web it lives in sessionStorage (cleared when the tab closes);
 * the 15-minute access token is kept in memory only.
 * shortcut: web refresh token is readable by page scripts; move to an httpOnly cookie set by the BFF for production.
 */
export const refreshStore = {
  get: async () => (Platform.OS === 'web' ? globalThis.sessionStorage?.getItem(KEY) ?? null : SecureStore.getItemAsync(KEY)),
  set: async (v: string) => (Platform.OS === 'web' ? globalThis.sessionStorage?.setItem(KEY, v) : SecureStore.setItemAsync(KEY, v)),
  clear: async () => (Platform.OS === 'web' ? globalThis.sessionStorage?.removeItem(KEY) : SecureStore.deleteItemAsync(KEY)),
};
