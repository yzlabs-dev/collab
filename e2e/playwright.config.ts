import { defineConfig, devices } from '@playwright/test';

const APP_PORT = 8787;

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  // Local D1 rejects concurrent writes (SQLITE_BUSY) while several tests seed
  // users through wrangler; one worker keeps the suite deterministic.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${APP_PORT}`,
    trace: 'on-first-retry',
  },
  // `pnpm dev` builds the SPA, then serves assets and the API from one Worker on
  // the app port (T007). The Vite dev server also starts and is unused here.
  // Migrations run first: the seeding helpers below and the bootstrap admin both
  // write to the local D1, which is empty on a fresh CI checkout.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: 'pnpm db:migrate:local && pnpm dev',
          env: process.env.UI_SHOTS ? { VITE_UI_GALLERY: '1' } : {},
          url: `http://localhost:${APP_PORT}/api/v1/health`,
          cwd: '..',
          // A stale dev server can be alive but unresponsive; fail fast instead
          // of reusing it and hanging every request.
          reuseExistingServer: false,
          timeout: 240_000,
        },
      ],
  projects: [
    {
      name: 'chromium',
      testMatch: ['tests/**/*.spec.ts', 'a11y/**/*.spec.ts'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // Screenshot harness (`pnpm ui:shots`). Excluded from `pnpm e2e` and CI,
      // which pass `--project=chromium`.
      name: 'ui-shots',
      testMatch: ['ui/**/*.spec.ts'],
      timeout: 300_000,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
