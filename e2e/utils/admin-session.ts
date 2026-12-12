import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import type { BrowserContext } from '@playwright/test';

const APP_ORIGIN = 'http://localhost:8787';

/**
 * Signs the browser in as the bootstrap admin without going through Google.
 * This seeds only a D1 session row for the E2E database; no production code or
 * test-only route is involved. OAuth itself is covered by apps/api tests.
 */
export async function signInAsBootstrapAdmin(context: BrowserContext): Promise<void> {
  // The first request that needs auth seeds the admin from BOOTSTRAP_ADMIN_EMAIL.
  await fetch(`${APP_ORIGIN}/api/v1/me`).catch(() => undefined);

  const token = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(token).digest('hex');
  const now = Date.now();
  const sessionId = `01E2E${now.toString(36).toUpperCase().padStart(21, '0').slice(0, 21)}`;
  const expiresAt = now + 30 * 24 * 60 * 60 * 1000;
  const sql = `INSERT OR REPLACE INTO sessions (id, user_id, token_hash, created_at, last_used_at, expires_at, revoked_at, user_agent, country) SELECT '${sessionId}', id, '${hash}', ${now}, ${now}, ${expiresAt}, NULL, 'playwright', NULL FROM users WHERE role = 'admin' AND status = 'active' ORDER BY created_at LIMIT 1`;

  const repoRoot = path.resolve(process.cwd(), '..');
  execFileSync(
    path.join(repoRoot, 'node_modules', '.bin', 'wrangler'),
    ['d1', 'execute', 'collab', '--local', '--command', sql],
    {
      cwd: path.join(repoRoot, 'apps', 'api'),
      stdio: 'pipe',
      timeout: 120_000,
    },
  );

  await context.addCookies([
    {
      name: 'session',
      value: token,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
}
