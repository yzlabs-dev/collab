import type { AppErrorShape } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { users } from '../src/db/schema';
import { setSessionCookie } from '../src/lib/cookies';
import { auth } from '../src/middleware/auth';
import { errorHandler } from '../src/middleware/error-handler';
import { resolveConfig } from '../src/middleware/config';
import { requireAdmin } from '../src/middleware/require-admin';
import type { AppEnv, Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);

function authApp() {
  const app = new Hono<AppEnv>();
  app.use('*', resolveConfig());
  app.get('/api/me', auth(), (c) =>
    c.json({
      id: c.var.user.id,
      role: c.var.user.role,
      sessionId: c.var.session.id,
    }),
  );
  app.get('/api/admin', auth(), requireAdmin(), (c) => c.json({ ok: true }));
  app.get('/set-cookie', (c) => {
    setSessionCookie(c, c.var.config, 'raw-token');
    return c.body(null);
  });
  app.onError(errorHandler);
  return app;
}

const app = authApp();

function withEnv(overrides: Partial<Env> = {}): Env {
  return { ...bindings, ...overrides };
}

describe('auth middleware', () => {
  it('rejects requests without a session cookie', async () => {
    const response = await app.request('https://app.example/api/me', {}, withEnv());
    expect(response.status).toBe(401);
    expect(((await response.json()) as AppErrorShape).error.code).toBe('unauthorized');
  });

  it('rejects unknown tokens', async () => {
    const response = await app.request(
      'https://app.example/api/me',
      { headers: { cookie: 'session=not-a-real-token' } },
      withEnv(),
    );
    expect(response.status).toBe(401);
  });

  it('accepts the development cookie and exposes the DB-backed role', async () => {
    const user = await makeUser(db);
    const { token, session } = await createSession(db, user, new Request('https://app.example'));

    const response = await app.request(
      'https://app.example/api/me',
      { headers: { cookie: `session=${token}` } },
      withEnv(),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id: user.id,
      role: 'member',
      sessionId: session.id,
    });
  });

  it('uses __Host-session outside development', async () => {
    const user = await makeUser(db);
    const { token } = await createSession(db, user, new Request('https://app.example'));

    const devName = await app.request(
      'https://app.example/api/me',
      { headers: { cookie: `session=${token}` } },
      withEnv({ ENVIRONMENT: 'test' }),
    );
    expect(devName.status).toBe(401);

    const response = await app.request(
      'https://app.example/api/me',
      { headers: { cookie: `__Host-session=${token}` } },
      withEnv({ ENVIRONMENT: 'test' }),
    );
    expect(response.status).toBe(200);
  });

  it('rejects a session whose user was disabled', async () => {
    const user = await makeUser(db);
    const { token } = await createSession(db, user, new Request('https://app.example'));
    await db.update(users).set({ status: 'disabled' }).where(eq(users.id, user.id)).run();

    const response = await app.request(
      'https://app.example/api/me',
      { headers: { cookie: `session=${token}` } },
      withEnv(),
    );
    expect(response.status).toBe(401);
  });

  it('enforces admin-only routes with a DB role change on the next request', async () => {
    const user = await makeUser(db, { role: 'member' });
    const { token } = await createSession(db, user, new Request('https://app.example'));
    const cookie = `session=${token}`;

    const denied = await app.request(
      'https://app.example/api/admin',
      { headers: { cookie } },
      withEnv(),
    );
    expect(denied.status).toBe(403);

    await db.update(users).set({ role: 'admin' }).where(eq(users.id, user.id)).run();
    const allowed = await app.request(
      'https://app.example/api/admin',
      { headers: { cookie } },
      withEnv(),
    );
    expect(allowed.status).toBe(200);
  });

  it('sets the exact cookie attributes', async () => {
    const dev = await app.request('https://app.example/set-cookie', {}, withEnv());
    const devCookie = dev.headers.get('set-cookie') ?? '';
    expect(devCookie).toContain('session=raw-token');
    expect(devCookie).toContain('HttpOnly');
    expect(devCookie).toContain('SameSite=Lax');
    expect(devCookie).toContain('Path=/');
    expect(devCookie).not.toContain('Secure');

    const production = await app.request(
      'https://app.example/set-cookie',
      {},
      withEnv({ ENVIRONMENT: 'test' }),
    );
    const cookie = production.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('__Host-session=raw-token');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Domain=');
    expect(cookie).toContain('Max-Age=2592000');
  });
});
