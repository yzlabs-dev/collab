import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const migrations = await readD1Migrations('./drizzle');

export default defineConfig({
  define: { __TEST_SUPPORT__: 'true' },
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          BOOTSTRAP_ADMIN_EMAIL: 'bootstrap@example.com',
          GOOGLE_CLIENT_ID: 'test-client',
          GOOGLE_CLIENT_SECRET: 'test-client-secret',
          COOKIE_SIGNING_SECRET: 'test-cookie-secret',
          GOOGLE_OAUTH_BASE_URL: 'https://oauth.test',
          GOOGLE_JWKS_URL: 'https://oauth.test/jwks',
          EMAIL_FROM: 'notifications@example.com',
          EMAIL_REPLY_TO: 'admin@example.com',
        },
        assets: {
          directory: './test/fixtures/assets',
          binding: 'ASSETS',
          run_worker_first: ['/api/*'],
          assetConfig: {
            html_handling: 'auto-trailing-slash',
            not_found_handling: 'single-page-application',
          },
        },
      },
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/apply-migrations.ts'],
    // Integration tests drive the real Worker through Miniflare and D1. A
    // 2-core CI runner is several times slower than a laptop, and the default
    // 5 s was timing out multi-request flows that pass locally.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: './coverage',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts'],
      thresholds: {
        'src/policy/**/*.ts': { lines: 95 },
        'src/services/**/*.ts': { lines: 80 },
      },
    },
  },
});
