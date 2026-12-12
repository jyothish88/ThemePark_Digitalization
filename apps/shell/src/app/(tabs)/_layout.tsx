import Ionicons from '@expo/vector-icons/Ionicons';
import { useShell } from '@parkpal/shell-sdk';
import { useBreakpoint, useTheme } from '@parkpal/ui';
import { Redirect, router } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import { Pressable, type ColorValue } from 'react-native';
import { useAuthStatus } from '../../shell/ShellProvider';

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

/** Bottom tabs on phones, a left rail from 768 px (guide Part E). */
export default function TabsLayout() {
  const status = useAuthStatus();
  const { flags } = useShell();
  const { sideNav } = useBreakpoint();
  const { colors } = useTheme();
  if (status === 'signedOut') return <Redirect href="/welcome" />;
  return (
    <Tabs
      screenOptions={{
        tabBarPosition: sideNav ? 'left' : 'bottom',
        tabBarVariant: sideNav ? 'material' : 'uikit',
        tabBarActiveTintColor: colors.primary,
        tabBarLabelPosition: sideNav ? 'below-icon' : undefined,
        headerRight: () => (
          <Pressable accessibilityRole="button" accessibilityLabel="Notifications" onPress={() => router.push('/notifications')} style={{ padding: 10, marginRight: 6 }}>
            <Ionicons name="notifications-outline" size={24} color={colors.text} />
          </Pressable>
        ),
      }}
    >
      <Tabs.Screen name="explore" options={{ title: 'Explore', tabBarIcon: icon('map-outline'), href: flags.wait ? undefined : null }} />
      <Tabs.Screen name="passes" options={{ title: 'Passes', headerShown: false, tabBarIcon: icon('ticket-outline'), href: flags.pass ? undefined : null }} />
      <Tabs.Screen name="dine" options={{ title: 'Dine', tabBarIcon: icon('fast-food-outline'), href: flags.dining ? undefined : null }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
    </Tabs>
  );
}
