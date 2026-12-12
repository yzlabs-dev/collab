import { createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { batch } from '../../src/db/batch';
import { createDb } from '../../src/db/client';
import { invites, users } from '../../src/db/schema';
import { normalizeEmail } from '../../src/lib/email';
import { makeUser } from '../factories';
import { migrateTestDb } from '../helpers/db';

const d1 = (env as unknown as { DB: D1Database }).DB;
const db = createDb(d1);
const ids = createIdGenerator();

async function insertInvite(email: string, invitedBy: string, overrides: { token?: string } = {}) {
  const id = ids.ulid();
  await db
    .insert(invites)
    .values({
      id,
      email,
      tokenHash: overrides.token ?? `hash-${id}`,
      invitedBy,
      createdAt: Date.now(),
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    })
    .run();
  return id;
}

describe('migrations', () => {
  it('is idempotent through the migration tracker', async () => {
    await expect(migrateTestDb()).resolves.toBeUndefined();
    const row = await d1
      .prepare('SELECT count(*) AS count FROM d1_migrations')
      .first<{ count: number }>();
    expect(row?.count).toBeGreaterThan(0);
  });
});

describe('invites', () => {
  it('allows one open invite per email and reopens after revoke/accept', async () => {
    const inviter = await makeUser(db);
    const email = 'invitee@example.com';

    const first = await insertInvite(email, inviter.id);
    const duplicate = () =>
      d1
        .prepare(
          'INSERT INTO invites (id, email, token_hash, invited_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(ids.ulid(), email, `hash-${ids.ulid()}`, inviter.id, Date.now(), Date.now() + 1000)
        .run();
    await expect(duplicate()).rejects.toThrow(/UNIQUE/i);

    await db.update(invites).set({ revokedAt: Date.now() }).where(eq(invites.id, first)).run();

    const second = await insertInvite(email, inviter.id);
    await db
      .update(invites)
      .set({ acceptedAt: Date.now(), acceptedUserId: inviter.id })
      .where(eq(invites.id, second))
      .run();

    await expect(insertInvite(email, inviter.id)).resolves.toBeDefined();
  });
});

describe('users', () => {
  it('normalizes email and enforces uniqueness on the normalized form', async () => {
    expect(normalizeEmail('  Ada@Example.COM ')).toBe('ada@example.com');

    const user = await makeUser(db, { email: '  Ada@Example.COM ' });
    expect(user.email).toBe('ada@example.com');

    await expect(
      d1
        .prepare(
          'INSERT INTO users (id, email, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        )
        .bind(ids.ulid(), 'ada@example.com', 'Duplicate', 1, 1)
        .run(),
    ).rejects.toThrow(/UNIQUE/i);
  });

  it('rejects invalid role and status values at the database', async () => {
    const insert = (id: string, email: string, role: string, status: string) =>
      d1
        .prepare(
          'INSERT INTO users (id, email, name, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(id, email, 'Invalid', role, status, 1, 1)
        .run();

    await expect(insert(ids.ulid(), 'role@example.com', 'owner', 'active')).rejects.toThrow(
      /CHECK/i,
    );
    await expect(insert(ids.ulid(), 'status@example.com', 'member', 'pending')).rejects.toThrow(
      /CHECK/i,
    );
  });
});

describe('foreign keys', () => {
  it('are enforced in the local D1 test environment', async () => {
    const pragma = await d1.prepare('PRAGMA foreign_keys').first<Record<string, number>>();
    expect(Object.values(pragma ?? {})[0]).toBe(1);

    await expect(
      d1
        .prepare(
          'INSERT INTO oauth_identities (id, user_id, provider, provider_subject, email, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(ids.ulid(), '01ARZ3NDEKTSV4RRFFQ69G5FAV', 'google', 'sub-1', 'x@example.com', 1)
        .run(),
    ).rejects.toThrow(/FOREIGN KEY/i);
  });
});

describe('batch', () => {
  it('writes multiple statements atomically', async () => {
    const now = Date.now();
    const rows = [
      { id: ids.ulid(), email: 'batch-1@example.com' },
      { id: ids.ulid(), email: 'batch-2@example.com' },
    ];

    await batch(db, [
      db.insert(users).values({ ...rows[0]!, name: 'Batch One', createdAt: now, updatedAt: now }),
      db.insert(users).values({ ...rows[1]!, name: 'Batch Two', createdAt: now, updatedAt: now }),
    ]);

    const stored = await d1
      .prepare('SELECT count(*) AS count FROM users WHERE email LIKE ?')
      .bind('batch-%@example.com')
      .first<{ count: number }>();
    expect(stored?.count).toBe(2);
  });
});
