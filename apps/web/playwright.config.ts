import { defineConfig } from '@playwright/test';
import { e2eLocaleStorageState } from './e2e/support/locale';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
process.env.E2E_API_URL ??= `${baseURL.replace(/\/+$/, '')}/api/v1`;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['html', { open: 'never', outputFolder: 'playwright-report' }], ['list']],
  globalSetup: './e2e/support/seed.ts',
  globalTeardown: './e2e/support/teardown.ts',
  use: {
    baseURL,
    storageState: e2eLocaleStorageState(baseURL),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
