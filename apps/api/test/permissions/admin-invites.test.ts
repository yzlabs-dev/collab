import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { createDb } from '../../src/db/client';
import type { Env } from '../../src/env';
import { createSession } from '../../src/services/sessions';
import { makeUser } from '../factories';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const origin = 'http://localhost:8787';
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;
const CSRF = { 'x-requested-with': 'collab', origin };

function testEnv(): Env {
  const queue = {
    send: async () => {},
    sendBatch: async () => {},
  } as unknown as Queue;
  return { ...bindings, Q_EMAIL: queue } as Env;
}

async function sessionCookie(role: 'admin' | 'member', status: 'active' | 'disabled' = 'active') {
  const user = await makeUser(db, { role, status });
  const { token } = await createSession(db, user, new Request(origin));
  return `session=${token}`;
}

function call(env: Env, path: string, init: RequestInit = {}) {
  return app.fetch(new Request(`${origin}${path}`, init), env, ctx);
}

const routes = [
  { method: 'GET', path: '/api/v1/admin/invites', body: undefined },
  {
    method: 'POST',
    path: '/api/v1/admin/invites',
    body: JSON.stringify({ email: 'matrix@example.com' }),
  },
  { method: 'POST', path: '/api/v1/admin/invites/missing/resend', body: undefined },
  { method: 'DELETE', path: '/api/v1/admin/invites/missing', body: undefined },
  { method: 'GET', path: '/api/v1/admin/email-log', body: undefined },
] as const;

describe('admin invite route permissions', () => {
  const env = testEnv();

  for (const route of routes) {
    it(`${route.method} ${route.path}: anon 401, member 403, disabled 401, admin allowed`, async () => {
      const admin = await sessionCookie('admin');
      const member = await sessionCookie('member');
      const disabled = await sessionCookie('member', 'disabled');

      const headersFor = (cookie?: string) => ({
        ...CSRF,
        ...(cookie ? { cookie } : {}),
        ...(route.body ? { 'content-type': 'application/json' } : {}),
      });

      const anon = await call(env, route.path, {
        method: route.method,
        headers: headersFor(),
        body: route.body,
      });
      expect(anon.status).toBe(401);
      expect(await anon.json()).toMatchObject({ error: { code: 'unauthorized' } });

      const asMember = await call(env, route.path, {
        method: route.method,
        headers: headersFor(member),
        body: route.body,
      });
      expect(asMember.status).toBe(403);
      expect(await asMember.json()).toMatchObject({ error: { code: 'forbidden' } });

      const asDisabled = await call(env, route.path, {
        method: route.method,
        headers: headersFor(disabled),
        body: route.body,
      });
      expect(asDisabled.status).toBe(401);

      const asAdmin = await call(env, route.path, {
        method: route.method,
        headers: headersFor(admin),
        body: route.body,
      });
      expect(asAdmin.status).not.toBe(401);
      expect(asAdmin.status).not.toBe(403);
    });
  }
});
