import { Button, Text, space, useTheme } from '@parkpal/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const SLIDES = [
  ['Live waits, everywhere', 'See every queue on the park map, updated as it happens.'],
  ['Skip the line', 'Book a virtual pass and come back when your window opens.'],
  ['Food without the queue', 'Order ahead and pick up your tray at a window.'],
] as const;

export default function Welcome() {
  const { colors } = useTheme();
  const [i, setI] = useState(0);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1, justifyContent: 'center', padding: space.xl, gap: space.xl, maxWidth: 520, width: '100%', alignSelf: 'center' }}>
        <Text variant="title">ParkPal</Text>
        <View accessibilityLiveRegion="polite" style={{ gap: space.sm, minHeight: 110 }}>
          <Text variant="heading">{SLIDES[i]![0]}</Text>
          <Text muted>{SLIDES[i]![1]}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: space.sm }} accessibilityRole="image" accessibilityLabel={`Slide ${i + 1} of ${SLIDES.length}`}>
          {SLIDES.map((_, j) => <View key={j} style={{ width: 24, height: 6, borderRadius: 3, backgroundColor: j === i ? colors.primary : colors.border }} />)}
        </View>
        {i < SLIDES.length - 1 ? <Button title="Next" variant="secondary" onPress={() => setI(i + 1)} /> : null}
        <Button title="Create account" onPress={() => router.push('/signup')} />
        <Button title="I already have an account" variant="ghost" onPress={() => router.push('/login')} />
      </View>
    </SafeAreaView>
  );
}
