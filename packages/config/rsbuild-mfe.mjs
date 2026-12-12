// Shared Rsbuild + Module Federation setup for the web runtime (Phase 6).
// Remotes and the host share the same singletons, so React context (theme, shell, query client) crosses the boundary.
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import { pluginReact } from '@rsbuild/plugin-react';
import { fileURLToPath } from 'node:url';

const single = { singleton: true, requiredVersion: false };
export const shared = {
  react: single,
  'react-dom': single,
  'react-native-web': single,
  'react-native-svg': single,
  '@tanstack/react-query': single,
  '@parkpal/ui': single,
  '@parkpal/shell-sdk': single,
  '@parkpal/contracts': single,
};

/** Rsbuild config for one MFE remote or the host. */
export function mfeConfig({ name, port, exposes, remotes, env = {}, html }) {
  return {
    plugins: [
      pluginReact(),
      pluginModuleFederation({ name, exposes, remotes, shared, dts: false }),
    ],
    server: { port, cors: true },
    dev: { assetPrefix: `http://localhost:${port}/` },
    output: { assetPrefix: 'auto', distPath: { root: 'dist-web' } },
    html,
    // react-native-svg's web build still references native-only exports (TurboModuleRegistry, asset registry); Metro tolerates them too.
    tools: { rspack: { module: { parser: { javascript: { exportsPresence: 'warn' } } } } },
    resolve: {
      alias: {
        'react-native$': 'react-native-web',
        '@react-native/assets-registry/registry': fileURLToPath(
          new URL('./shims/assets-registry.mjs', import.meta.url),
        ),
      },
      // Platform files first, like Metro does for web.
      extensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    },
    source: {
      define: {
        __DEV__: JSON.stringify(process.env.NODE_ENV !== 'production'),
        'process.env.EXPO_OS': JSON.stringify('web'),
        ...Object.fromEntries(
          Object.entries({
            EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY:
              process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '',
            ...env,
          }).map(([k, v]) => [`process.env.${k}`, JSON.stringify(v)]),
        ),
      },
    },
  };
}
