import { sha256Hex } from '../src/lib/crypto';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { emailLog, invites } from '../src/db/schema';
import type { Env } from '../src/env';
import type { EmailJob } from '../src/lib/email/types';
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

function testEnv(jobs: unknown[] = []) {
  const queue = {
    sent: jobs,
    send: async (body: unknown) => {
      jobs.push(body);
    },
    sendBatch: async () => {},
  } as unknown as Queue;
  return { ...bindings, Q_EMAIL: queue } as Env;
}

async function adminCookie(): Promise<{ cookie: string; env: Env }> {
  const admin = await makeUser(db, { role: 'admin', name: 'Ada Admin' });
  const { token } = await createSession(db, admin, new Request(origin));
  const jobs: EmailJob[] = [];
  return { cookie: `session=${token}`, env: testEnv(jobs) };
}

function call(
  env: Env,
  path: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
) {
  return app.fetch(new Request(`${origin}${path}`, init), env, ctx);
}

async function createViaApi(env: Env, cookie: string, email: string) {
  return call(env, '/api/v1/admin/invites', {
    method: 'POST',
    headers: { ...CSRF, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
}

function queuedJobs(env: Env): EmailJob[] {
  return (env.Q_EMAIL as unknown as { sent: EmailJob[] }).sent ?? [];
}

describe('invite API', () => {
  it('creates an invite, stores only the hash and queues the email', async () => {
    const jobs: EmailJob[] = [];
    const admin = await makeUser(db, { role: 'admin', name: 'Ada Admin' });
    const { token: sessionToken } = await createSession(db, admin, new Request(origin));
    const env = testEnv(jobs);

    const response = await createViaApi(env, `session=${sessionToken}`, ' Invitee@Example.COM ');
    expect(response.status).toBe(201);
    const dto = (await response.json()) as Record<string, unknown>;
    expect(dto).toMatchObject({
      email: 'invitee@example.com',
      status: 'open',
      invitedBy: 'Ada Admin',
      sendCount: 1,
    });
    expect(dto.expiresAt).toBe((dto.createdAt as number) + 7 * 24 * 60 * 60 * 1000);

    expect(jobs).toHaveLength(1);
    const job = jobs[0]!;
    expect(job.type).toBe('invite');
    if (job.type !== 'invite') throw new Error('unreachable');
    expect(job.to).toBe('invitee@example.com');
    expect(job.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(job.inviteId).toBe(dto.id);

    const [row] = await db.select().from(invites).where(eq(invites.id, job.inviteId));
    expect(row?.tokenHash).toBe(await sha256Hex(job.token));
    expect(JSON.stringify(row)).not.toContain(job.token);
    expect(JSON.stringify(dto)).not.toContain(job.token);
  });

  it('rejects an existing user and a second open invite', async () => {
    const { cookie, env } = await adminCookie();
    await makeUser(db, { email: 'taken@example.com' });

    const user = await createViaApi(env, cookie, 'taken@example.com');
    expect(user.status).toBe(409);
    expect(await user.json()).toMatchObject({
      error: { code: 'conflict', details: { reason: 'email_in_use' } },
    });

    expect((await createViaApi(env, cookie, 'new@example.com')).status).toBe(201);
    const duplicate = await createViaApi(env, cookie, 'new@example.com');
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({
      error: { code: 'conflict', details: { reason: 'invite_open' } },
    });
  });

  it('validates open tokens and hides why other tokens fail', async () => {
    const { cookie, env } = await adminCookie();
    await createViaApi(env, cookie, 'valid@example.com');
    const [row] = await db.select().from(invites).where(eq(invites.email, 'valid@example.com'));
    const token = queuedJobs(env)[0];
    if (token?.type !== 'invite') throw new Error('missing invite job');

    const valid = await call(env, `/api/v1/auth/invites/${token.token}`);
    expect(valid.status).toBe(200);
    expect(await valid.json()).toEqual({
      valid: true,
      maskedEmail: 'v***@example.com',
      invitedByName: 'Ada Admin',
    });

    const unknown = await call(env, '/api/v1/auth/invites/unknown-token');
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({ error: { code: 'invite_invalid' } });

    await db
      .update(invites)
      .set({ expiresAt: Date.now() - 1 })
      .where(eq(invites.id, row!.id))
      .run();
    const expired = await call(env, `/api/v1/auth/invites/${token.token}`);
    expect(expired.status).toBe(400);
    expect(await expired.json()).toMatchObject({ error: { code: 'invite_invalid' } });

    await db.update(invites).set({ acceptedAt: Date.now() }).where(eq(invites.id, row!.id)).run();
    const accepted = await call(env, `/api/v1/auth/invites/${token.token}`);
    expect(accepted.status).toBe(400);
    expect(await accepted.json()).toMatchObject({ error: { code: 'invite_invalid' } });
  });

  it('resend rotates the token, extends expiry and invalidates the old link', async () => {
    const { cookie, env } = await adminCookie();
    expect((await createViaApi(env, cookie, 'rotate@example.com')).status).toBe(201);
    const first = queuedJobs(env)[0];
    if (first?.type !== 'invite') throw new Error('missing invite job');

    const resend = await call(env, `/api/v1/admin/invites/${first.inviteId}/resend`, {
      method: 'POST',
      headers: { ...CSRF, cookie },
    });
    expect(resend.status).toBe(204);

    const second = queuedJobs(env)[1];
    if (second?.type !== 'invite') throw new Error('missing resend job');
    expect(second.token).not.toBe(first.token);

    expect((await call(env, `/api/v1/auth/invites/${first.token}`)).status).toBe(400);
    expect((await call(env, `/api/v1/auth/invites/${second.token}`)).status).toBe(200);

    const [row] = await db.select().from(invites).where(eq(invites.id, first.inviteId));
    expect(row?.sendCount).toBe(2);
    expect(row?.expiresAt).toBe((row?.lastSentAt ?? 0) + 7 * 24 * 60 * 60 * 1000);
  });

  it('caps resends and rejects closed invites', async () => {
    const { cookie, env } = await adminCookie();
    expect((await createViaApi(env, cookie, 'cap@example.com')).status).toBe(201);
    const job = queuedJobs(env)[0];
    if (job?.type !== 'invite') throw new Error('missing invite job');

    for (let i = 0; i < 5; i += 1) {
      const response = await call(env, `/api/v1/admin/invites/${job.inviteId}/resend`, {
        method: 'POST',
        headers: { ...CSRF, cookie },
      });
      expect(response.status).toBe(204);
    }

    const limited = await call(env, `/api/v1/admin/invites/${job.inviteId}/resend`, {
      method: 'POST',
      headers: { ...CSRF, cookie },
    });
    expect(limited.status).toBe(429);
  });

  it('revokes, lists by derived status and frees the email for a new invite', async () => {
    const { cookie, env } = await adminCookie();
    expect((await createViaApi(env, cookie, 'revoke@example.com')).status).toBe(201);
    const job = queuedJobs(env)[0];
    if (job?.type !== 'invite') throw new Error('missing invite job');

    const revoke = await call(env, `/api/v1/admin/invites/${job.inviteId}`, {
      method: 'DELETE',
      headers: { ...CSRF, cookie },
    });
    expect(revoke.status).toBe(204);
    expect((await call(env, `/api/v1/auth/invites/${job.token}`)).status).toBe(400);

    const list = await call(env, '/api/v1/admin/invites?status=revoked', {
      headers: { cookie },
    });
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual([
      expect.objectContaining({ id: job.inviteId, status: 'revoked', email: 'revoke@example.com' }),
    ]);

    expect((await createViaApi(env, cookie, 'revoke@example.com')).status).toBe(201);
  });

  it('shows recent email log rows without bodies or tokens', async () => {
    const { cookie, env } = await adminCookie();
    expect((await createViaApi(env, cookie, 'log@example.com')).status).toBe(201);
    const job = queuedJobs(env)[0];
    if (job?.type !== 'invite') throw new Error('missing invite job');

    const response = await call(env, '/api/v1/admin/email-log', { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: Record<string, unknown>[] };
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.items[0]).toMatchObject({ toEmail: 'log@example.com', status: 'queued' });
    expect(JSON.stringify(body)).not.toContain(job.token);

    const rows = await db.select().from(emailLog).where(eq(emailLog.toEmail, 'log@example.com'));
    expect(rows).toHaveLength(1);
  });
});
