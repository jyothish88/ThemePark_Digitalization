import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ShellProvider } from '../shell/ShellProvider';

export default function RootLayout() {
  const dark = useColorScheme() === 'dark';
  return (
    <SafeAreaProvider>
      <ThemeProvider value={dark ? DarkTheme : DefaultTheme}>
        <ShellProvider>
          <Stack screenOptions={{ headerBackTitle: 'Back' }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="welcome" options={{ headerShown: false }} />
            <Stack.Screen name="login" options={{ title: 'Sign in' }} />
            <Stack.Screen name="signup" options={{ title: 'Create account' }} />
            <Stack.Screen name="onboarding/ticket" options={{ title: 'Link your ticket' }} />
            <Stack.Screen name="onboarding/family" options={{ title: 'Who’s with you?' }} />
            <Stack.Screen name="ride/[id]" options={{ title: 'Ride' }} />
            <Stack.Screen name="cafe/[id]" options={{ title: 'Menu' }} />
            <Stack.Screen name="order/[id]" options={{ title: 'Your order' }} />
            <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
          </Stack>
        </ShellProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
