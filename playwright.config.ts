import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e', fullyParallel: false, workers: 1, timeout: 45000,
  reporter: 'list',
  globalTeardown: './tests/e2e-teardown.ts',
  use: { baseURL: 'http://127.0.0.1:3200', browserName: 'chromium', channel: process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined), screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: 'node --import tsx tests/e2e-server.ts', url: 'http://127.0.0.1:3200', reuseExistingServer: false, timeout: 120000 },
});
