import { defineConfig } from '@playwright/test';

const runtime = globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } };
const isCi = runtime.process?.env?.CI === 'true';

export default defineConfig({
  testDir: './apps/whiteboard/e2e',
  testMatch: /.*\.e2e\.ts/,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  reporter: isCi ? 'line' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev:sync & npm run dev:whiteboard',
    url: 'http://127.0.0.1:5173/',
    reuseExistingServer: !isCi,
    timeout: 120_000,
  },
});
