import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { users } from '../src/db/schema';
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

async function signIn(user: { id: string }) {
  const { token } = await createSession(db, user, new Request(origin));
  return `session=${token}`;
}

async function patch(cookie: string, id: string, body: Record<string, unknown>): Promise<Response> {
  return call(`/api/v1/admin/users/${id}`, {
    method: 'PATCH',
    headers: { ...CSRF, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('GET /admin/users', () => {
  it('lists every user with last login; members are forbidden', async () => {
    const admin = await makeUser(db, { role: 'admin', lastLoginAt: 1_700_000_000_000 });
    const member = await makeUser(db, { name: 'Member' });
    const adminCookie = await signIn(admin);
    const memberCookie = await signIn(member);

    const response = await call('/api/v1/admin/users', { headers: { cookie: adminCookie } });
    expect(response.status).toBe(200);
    const rows = (await response.json()) as { id: string; lastLoginAt: number | null }[];
    expect(rows.map((row) => row.id).sort()).toEqual([admin.id, member.id].sort());
    expect(rows.find((row) => row.id === admin.id)?.lastLoginAt).toBe(1_700_000_000_000);

    const forbidden = await call('/api/v1/admin/users', { headers: { cookie: memberCookie } });
    expect(forbidden.status).toBe(403);
    expect(((await forbidden.json()) as { error: { code: string } }).error.code).toBe('forbidden');

    const anonymous = await call('/api/v1/admin/users');
    expect(anonymous.status).toBe(401);
  });
});

describe('PATCH /admin/users/:id', () => {
  it('promotes and demotes while another active admin exists', async () => {
    const admin = await makeUser(db, { role: 'admin' });
    const other = await makeUser(db, { role: 'admin' });
    const cookie = await signIn(admin);

    const promoted = await patch(cookie, other.id, { role: 'member' });
    expect(promoted.status).toBe(200);
    expect(((await promoted.json()) as { role: string }).role).toBe('member');

    const demoted = await patch(cookie, other.id, { role: 'admin' });
    expect(demoted.status).toBe(200);
    expect(((await demoted.json()) as { role: string }).role).toBe('admin');
  });

  it('refuses to demote or disable the last active admin', async () => {
    // Earlier tests in this file leave extra admins behind; make the target the only one.
    await db.update(users).set({ role: 'member' }).where(eq(users.role, 'admin'));
    const admin = await makeUser(db, { role: 'admin' });
    const cookie = await signIn(admin);

    for (const body of [{ role: 'member' }, { status: 'disabled' }]) {
      const response = await patch(cookie, admin.id, body);
      expect(response.status).toBe(409);
      const payload = (await response.json()) as { error: { code: string; message: string } };
      expect(payload.error.code).toBe('last_admin');
      expect(payload.error.message).toContain('active admin');
    }
  });

  it('allows disabling the last admin once a second active admin exists', async () => {
    await db.update(users).set({ role: 'member' }).where(eq(users.role, 'admin'));
    const admin = await makeUser(db, { role: 'admin' });
    await makeUser(db, { role: 'admin' });
    const cookie = await signIn(admin);

    const response = await patch(cookie, admin.id, { status: 'disabled' });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { status: string }).status).toBe('disabled');
  });

  it('disabling a user revokes their sessions immediately', async () => {
    const admin = await makeUser(db, { role: 'admin' });
    const victim = await makeUser(db);
    const adminCookie = await signIn(admin);
    const victimCookie = await signIn(victim);

    expect((await call('/api/v1/me', { headers: { cookie: victimCookie } })).status).toBe(200);
    expect((await patch(adminCookie, victim.id, { status: 'disabled' })).status).toBe(200);
    expect((await call('/api/v1/me', { headers: { cookie: victimCookie } })).status).toBe(401);

    const enabled = await patch(adminCookie, victim.id, { status: 'active' });
    expect(enabled.status).toBe(200);
    // The old session stays revoked; sign-in works again through OAuth.
    expect((await call('/api/v1/me', { headers: { cookie: victimCookie } })).status).toBe(401);
  });

  it('returns 404 for unknown users and 422 for empty updates', async () => {
    const admin = await makeUser(db, { role: 'admin' });
    const cookie = await signIn(admin);

    expect((await patch(cookie, '01ARZ3NDEKTSV4RRFFQ69G5FAV', { role: 'member' })).status).toBe(
      404,
    );
    expect((await patch(cookie, admin.id, {})).status).toBe(422);
  });
});
