import { mfeConfig } from '@parkpal/config/rsbuild-mfe';

// No static remotes: src/remotes.ts reads /mfe-manifest.json at start-up, so remotes can change without rebuilding the host.
const cfg = mfeConfig({
  name: 'web_host',
  port: 3300,
  env: {
    BFF_URL: process.env.WEB_BFF_URL ?? 'http://localhost:4000',
    OPS_BFF_URL: process.env.WEB_OPS_BFF_URL ?? 'http://localhost:4001',
  },
  html: { title: 'ParkPal' },
});
export default { ...cfg, server: { ...cfg.server, historyApiFallback: true } };
