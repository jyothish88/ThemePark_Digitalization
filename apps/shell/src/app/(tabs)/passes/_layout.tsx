import { Stack } from 'expo-router';
export default function PassesLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Passes' }} />
      <Stack.Screen name="book" options={{ title: 'Book a pass' }} />
      <Stack.Screen name="[id]" options={{ title: 'Your pass' }} />
    </Stack>
  );
}
