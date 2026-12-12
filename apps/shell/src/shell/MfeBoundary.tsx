import { Button, EmptyState, ErrorState, Screen, Skeleton } from '@parkpal/ui';
import { Component, Suspense, type ReactNode } from 'react';
import type { MfeName } from '@parkpal/shell-sdk';
import { FLAGS } from './config';

class Boundary extends Component<{ name: string; children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error) {
    console.error(`[mfe:${this.props.name}]`, error);
  }
  override render() {
    if (this.state.error)
      return (
        <Screen>
          <ErrorState message={`This part of the app hit a problem. The rest still works.`} />
          <Button title="Reload this section" variant="secondary" onPress={() => this.setState({ error: null })} />
        </Screen>
      );
    return this.props.children;
  }
}

/** Every MFE mounts inside its flag check, ErrorBoundary and Suspense (guide C2 rules 5–6). */
export function Mfe({ name, children }: { name: MfeName; children: ReactNode }) {
  if (!FLAGS[name])
    return (
      <Screen>
        <EmptyState title="Coming soon" body="This feature is switched off right now." />
      </Screen>
    );
  return (
    <Boundary name={name}>
      <Suspense fallback={<Screen><Skeleton /></Screen>}>{children}</Suspense>
    </Boundary>
  );
}
