import { defineConfig } from '@playwright/test';

/**
 * Gate 5 smoke test. Needs the stack running: infra, the four services (ENFORCE_OPENING_HOURS=false),
 * both BFFs, and `pnpm --filter @parkpal/shell web` on :8081 (reused if already up).
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  use: { baseURL: 'http://localhost:8081', viewport: { width: 1280, height: 860 }, trace: 'retain-on-failure' },
  webServer: { command: 'npx expo start --web --port 8081', url: 'http://localhost:8081', reuseExistingServer: true, timeout: 180_000 },
});
