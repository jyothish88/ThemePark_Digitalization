import { Stack } from 'expo-router';
// Keep the pass list under /passes/book when it is opened straight from Explore, so Back lands on it.
export const unstable_settings = { initialRouteName: 'index' };
export default function PassesLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Passes' }} />
      <Stack.Screen name="book" options={{ title: 'Book a pass' }} />
      <Stack.Screen name="[id]" options={{ title: 'Your pass' }} />
    </Stack>
  );
}
