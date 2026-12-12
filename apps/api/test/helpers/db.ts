import { applyD1Migrations, env } from 'cloudflare:test';
import type { D1Migration } from '@cloudflare/vitest-plugin';

/**
 * Applies every migration to this test file's fresh D1 database through the
 * `d1_migrations` tracker. Idempotent: already-applied files are skipped.
 */
export async function migrateTestDb(): Promise<void> {
  const testEnv = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
  await applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS);
}
