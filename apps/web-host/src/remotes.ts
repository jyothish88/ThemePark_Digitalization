import { loadRemote, registerRemotes } from '@module-federation/enhanced/runtime';
import { lazy, type ComponentType } from 'react';

export type RemoteName = 'mfe_wait' | 'mfe_pass' | 'mfe_dining' | 'mfe_ops';

/** Reads the manifest at start-up (never cached), so a remote is swapped by editing one JSON file. */
export async function loadManifest(): Promise<Partial<Record<RemoteName, string>>> {
  const res = await fetch('/mfe-manifest.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`mfe-manifest.json: HTTP ${res.status}`);
  const manifest = (await res.json()) as Record<RemoteName, string>;
  registerRemotes(Object.entries(manifest).map(([name, entry]) => ({ name, entry })));
  return manifest;
}

/** One screen exported by a remote, loaded on first render. */
export function remoteScreen<P extends object>(remote: RemoteName, exportName: string) {
  return lazy(async () => {
    const mod = await loadRemote<Record<string, ComponentType<P>>>(remote);
    const C = mod?.[exportName];
    if (!C) throw new Error(`${remote} has no export ${exportName}`);
    return { default: C };
  });
}
