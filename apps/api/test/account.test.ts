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

function request(userAgent: string, country?: string): Request {
  return new Request(origin, {
    headers: {
      'user-agent': userAgent,
      ...(country ? { 'cf-ipcountry': country } : {}),
    },
  });
}

describe('profile', () => {
  it('updates name and timezone and validates IANA zones', async () => {
    const user = await makeUser(db);
    const { token } = await createSession(db, user, request('vitest'));
    const cookie = `session=${token}`;

    const response = await call('/api/v1/me', {
      method: 'PATCH',
      headers: { ...CSRF, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: '  Ada Lovelace ', timezone: 'Europe/Berlin' }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: { name: string; timezone: string } };
    expect(body.user).toMatchObject({ name: 'Ada Lovelace', timezone: 'Europe/Berlin' });

    const invalid = await call('/api/v1/me', {
      method: 'PATCH',
      headers: { ...CSRF, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ timezone: 'Mars/Phobos' }),
    });
    expect(invalid.status).toBe(422);

    const emptyName = await call('/api/v1/me', {
      method: 'PATCH',
      headers: { ...CSRF, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: '   ' }),
    });
    expect(emptyName.status).toBe(422);
  });

  it('requires authentication', async () => {
    const response = await call('/api/v1/me', {
      method: 'PATCH',
      headers: { ...CSRF, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Nobody' }),
    });
    expect(response.status).toBe(401);
  });
});

describe('sessions', () => {
  it('lists sessions with device labels and the current flag', async () => {
    const user = await makeUser(db);
    const current = await createSession(
      db,
      user,
      request(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
        'US',
      ),
    );
    await createSession(
      db,
      user,
      request(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1',
        'DE',
      ),
    );

    const response = await call('/api/v1/me/sessions', {
      headers: { cookie: `session=${current.token}` },
    });
    expect(response.status).toBe(200);
    const items = (await response.json()) as Array<Record<string, unknown>>;
    expect(items).toHaveLength(2);
    const byLabel = items.find((item) => item.deviceLabel === 'Chrome on macOS');
    expect(byLabel).toMatchObject({ current: true, country: 'US' });
    expect(items.some((item) => item.deviceLabel === 'Safari on iOS')).toBe(true);
  });

  it("revokes only the owner's sessions and 404s for others", async () => {
    const owner = await makeUser(db);
    const intruder = await makeUser(db);
    const ownerSession = await createSession(db, owner, request('vitest'));
    const victim = await createSession(db, owner, request('vitest'));
    const intruderSession = await createSession(db, intruder, request('vitest'));

    const denied = await call(`/api/v1/me/sessions/${victim.session.id}`, {
      method: 'DELETE',
      headers: { ...CSRF, cookie: `session=${intruderSession.token}` },
    });
    expect(denied.status).toBe(404);

    const revoked = await call(`/api/v1/me/sessions/${victim.session.id}`, {
      method: 'DELETE',
      headers: { ...CSRF, cookie: `session=${ownerSession.token}` },
    });
    expect(revoked.status).toBe(204);

    const after = await call('/api/v1/me', { headers: { cookie: `session=${victim.token}` } });
    expect(after.status).toBe(401);
  });

  it('revokes every other session but keeps the current one', async () => {
    const user = await makeUser(db);
    const current = await createSession(db, user, request('vitest'));
    const other = await createSession(db, user, request('vitest'));

    const response = await call('/api/v1/me/sessions/revoke-others', {
      method: 'POST',
      headers: { ...CSRF, cookie: `session=${current.token}` },
    });
    expect(response.status).toBe(204);

    expect(
      (await call('/api/v1/me', { headers: { cookie: `session=${current.token}` } })).status,
    ).toBe(200);
    expect(
      (await call('/api/v1/me', { headers: { cookie: `session=${other.token}` } })).status,
    ).toBe(401);
  });
});

describe('member directory', () => {
  it('returns only active users with public fields', async () => {
    const viewer = await makeUser(db, { name: 'Viewer' });
    const active = await makeUser(db, { name: 'Active Person' });
    const disabled = await makeUser(db, { name: 'Disabled Person', status: 'disabled' });
    const { token } = await createSession(db, viewer, request('vitest'));

    const response = await call('/api/v1/users', { headers: { cookie: `session=${token}` } });
    expect(response.status).toBe(200);
    const items = (await response.json()) as Array<Record<string, unknown>>;
    expect(items.map((item) => item.id)).toContain(active.id);
    expect(items.map((item) => item.id)).not.toContain(disabled.id);
    expect(Object.keys(items[0] ?? {}).sort()).toEqual(['avatarUrl', 'id', 'name']);
  });
});
