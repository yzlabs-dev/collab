import { defineConfig, devices } from '@playwright/test';

const WEB_PORT = 4173;
const API_PORT = 8787;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${WEB_PORT}`,
    trace: 'on-first-retry',
  },
  // Temporary until T007 serves the SPA from the Worker: Playwright starts the
  // API do and a static preview that proxies /api to it, giving one origin.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: 'pnpm --filter @collab/api dev',
          port: API_PORT,
          cwd: '..',
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
        {
          command: `pnpm --filter @collab/web build && pnpm --filter @collab/web preview --port ${WEB_PORT}`,
          port: WEB_PORT,
          cwd: '..',
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
      ],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
