import { useOps, type StaffRole } from '@parkpal/shell-sdk';
import { Chip, Row, Screen, space, Text } from '@parkpal/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { KitchenBoard } from './Kitchen';
import { useOpsLive } from './live';
import { Overview } from './Overview';
import { RidesTable } from './Rides';
import { SlotsEditor } from './Slots';

const SECTIONS = [
  { id: 'overview', title: 'Overview', roles: ['staff', 'admin'], C: Overview },
  { id: 'rides', title: 'Rides', roles: ['staff', 'admin'], C: RidesTable },
  { id: 'slots', title: 'Pass capacity', roles: ['staff', 'admin'], C: SlotsEditor },
  { id: 'kitchen', title: 'Kitchen', roles: ['staff', 'kitchen', 'admin'], C: KitchenBoard },
] as const satisfies readonly {
  id: string;
  title: string;
  roles: readonly StaffRole[];
  C: () => unknown;
}[];

/** Role guard is UX only: the Ops BFF enforces the same roles on every route. */
export const sectionsFor = (role: StaffRole) =>
  SECTIONS.filter((s) => (s.roles as readonly StaffRole[]).includes(role));

export function OpsConsole() {
  const { role } = useOps();
  useOpsLive();
  const allowed = sectionsFor(role);
  const [id, setId] = useState<string>(allowed[0]!.id);
  const current = allowed.find((s) => s.id === id) ?? allowed[0]!;
  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        Park operations
      </Text>
      {allowed.length > 1 ? (
        <Row wrap>
          {allowed.map((s) => (
            <Chip
              key={s.id}
              label={s.title}
              selected={s.id === current.id}
              onPress={() => setId(s.id)}
            />
          ))}
        </Row>
      ) : null}
      <View style={{ marginTop: space.sm }}>
        <current.C />
      </View>
    </Screen>
  );
}
