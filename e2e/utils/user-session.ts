import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import type { BrowserContext } from '@playwright/test';

export interface SeededUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'member';
}

/**
 * Seeds a user and a D1 session directly, then hands the cookie to the browser.
 * Used for multi-user E2E flows that cannot complete Google OAuth.
 */
export async function signInAsUser(
  context: BrowserContext,
  user: { email: string; name: string; role?: 'admin' | 'member' },
): Promise<SeededUser> {
  const role = user.role ?? 'member';
  const now = Date.now();
  // User ids are ULIDs in the app; API inputs such as CreateDmInput validate that.
  const id = `01E2E${randomBytes(11).toString('hex').toUpperCase().slice(0, 21)}`;
  const token = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(token).digest('hex');
  const sessionId = `01E2ES${now.toString(36).toUpperCase().padStart(20, '0').slice(0, 20)}`;
  const expiresAt = now + 30 * 24 * 60 * 60 * 1000;

  const sql = [
    `INSERT INTO users (id, email, name, avatar_url, role, status, timezone, created_at, updated_at) VALUES ('${id}', '${user.email}', '${user.name}', NULL, '${role}', 'active', 'UTC', ${now}, ${now}) ON CONFLICT(email) DO UPDATE SET name = excluded.name, role = excluded.role;`,
    `INSERT OR REPLACE INTO sessions (id, user_id, token_hash, created_at, last_used_at, expires_at, revoked_at, user_agent, country) SELECT '${sessionId}', id, '${hash}', ${now}, ${now}, ${expiresAt}, NULL, 'playwright', NULL FROM users WHERE email = '${user.email}';`,
  ].join('\n');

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

  return { id, email: user.email, name: user.name, role };
}
