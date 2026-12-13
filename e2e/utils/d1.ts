import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** Synchronous pause; the seeding helpers are called from test setup, not a loop. */
function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Runs one statement against the local D1 used by `wrangler dev`.
 *
 * The dev server holds the same SQLite file, so a write can fail with
 * SQLITE_BUSY while the Worker is serving. Retrying with a short backoff keeps
 * the journeys deterministic instead of relying on Playwright's retry to hide it.
 */
export function executeLocalD1(sql: string): void {
  const repoRoot = path.resolve(process.cwd(), '..');
  const bin = path.join(repoRoot, 'node_modules', '.bin', 'wrangler');

  for (let attempt = 1; ; attempt += 1) {
    try {
      execFileSync(bin, ['d1', 'execute', 'collab', '--local', '--command', sql], {
        cwd: path.join(repoRoot, 'apps', 'api'),
        stdio: 'pipe',
        timeout: 120_000,
      });
      return;
    } catch (error) {
      if (attempt === 5) throw error;
      sleep(200 * attempt);
    }
  }
}
