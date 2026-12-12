import type { GuestApi } from '@parkpal/shell-sdk';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * Best effort: Expo push tokens need a real device and an EAS project id. In-app socket
 * notifications work regardless, so any failure here is silent.
 */
export async function registerPush(api: GuestApi) {
  try {
    if (Platform.OS === 'web' || !Device.isDevice) return;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    if (!projectId) return;
    const perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.POST('/me/push-token', { body: { token: data, platform: Platform.OS === 'ios' ? 'ios' : 'android' } });
  } catch {
    // ignored on purpose
  }
}
