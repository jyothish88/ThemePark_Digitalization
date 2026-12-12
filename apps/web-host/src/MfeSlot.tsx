import { Button, ErrorState, Screen, Skeleton } from '@parkpal/ui';
import { Component, Suspense, type ReactNode } from 'react';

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
          <ErrorState message="This part of the app couldn't load. The rest still works." />
          <Button
            title="Try again"
            variant="secondary"
            onPress={() => this.setState({ error: null })}
          />
        </Screen>
      );
    return this.props.children;
  }
}

/** A remote that fails to download or crashes is contained here, like <Mfe> in the Expo shell. */
export function MfeSlot({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Boundary name={name}>
      <Suspense
        fallback={
          <Screen>
            <Skeleton />
          </Screen>
        }
      >
        {children}
      </Suspense>
    </Boundary>
  );
}
