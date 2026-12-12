import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const origin = 'http://localhost:8787';
const CSRF = { 'x-requested-with': 'collab', origin };
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

function call(path: string, init: RequestInit = {}) {
  return app.fetch(new Request(`${origin}${path}`, init), bindings, ctx);
}

describe('GET /me and logout', () => {
  it('returns the current user for a valid session', async () => {
    const user = await makeUser(db, { role: 'admin', name: 'Ada Lovelace' });
    const { token } = await createSession(db, user, new Request(origin));

    const response = await call('/api/v1/me', { headers: { cookie: `session=${token}` } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: Record<string, unknown> };
    expect(body.user).toMatchObject({
      id: user.id,
      email: user.email,
      name: 'Ada Lovelace',
      role: 'admin',
      timezone: 'UTC',
    });
    expect(body).toMatchObject({ unreadNotifications: 0, preferencesSummary: {} });
  });

  it('rejects unauthenticated requests', async () => {
    const response = await call('/api/v1/me');
    expect(response.status).toBe(401);
  });

  it('logs out by revoking the session and clearing the cookie', async () => {
    const user = await makeUser(db);
    const { token } = await createSession(db, user, new Request(origin));
    const cookie = `session=${token}`;

    const logout = await call('/api/v1/auth/logout', {
      method: 'POST',
      headers: { ...CSRF, cookie },
    });
    expect(logout.status).toBe(204);
    expect(logout.headers.get('set-cookie')).toContain('session=');

    const after = await call('/api/v1/me', { headers: { cookie } });
    expect(after.status).toBe(401);
  });
});
