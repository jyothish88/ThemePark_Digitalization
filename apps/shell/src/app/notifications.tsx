import { useApiQuery, useShell } from '@parkpal/shell-sdk';
import { Card, EmptyState, QueryView, Screen, Text } from '@parkpal/ui';
import { View } from 'react-native';

type Note = { id: string; title: string; body: string; createdAt: string };

export default function Notifications() {
  const { api } = useShell();
  const q = useApiQuery<Note[]>(['notifications'], () => api.GET('/me/notifications') as never);
  return (
    <Screen>
      <QueryView query={q} empty={(d) => d.length === 0} emptyState={<EmptyState title="No notifications yet" body="We’ll tell you when your pass window opens or your food is ready." />}>
        {(list) => (
          <View style={{ gap: 12 }}>
            {list.map((n) => (
              <Card key={n.id}>
                <Text variant="label">{n.title}</Text>
                <Text>{n.body}</Text>
                <Text variant="caption" muted>{new Date(n.createdAt).toLocaleString()}</Text>
              </Card>
            ))}
          </View>
        )}
      </QueryView>
    </Screen>
  );
}
