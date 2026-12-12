import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { sessions, users } from '../src/db/schema';
import { sha256Hex } from '../src/lib/crypto';
import {
  ABSOLUTE_MAX_MS,
  createSession,
  listSessions,
  revokeAllForUser,
  revokeOthers,
  revokeSession,
  validateSession,
} from '../src/services/sessions';
import { makeUser } from './factories';

const d1 = (env as unknown as { DB: D1Database }).DB;
const db = createDb(d1);
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 0, 1);

const request = new Request('https://collab.example/api/v1/health', {
  headers: { 'user-agent': 'vitest-agent', 'cf-ipcountry': 'de' },
});

describe('sessions', () => {
  it('stores only the SHA-256 of the raw token and returns the user', async () => {
    const user = await makeUser(db);
    const { token, session } = await createSession(db, user, request, T0);

    const [row] = await db.select().from(sessions).where(eq(sessions.id, session.id));
    expect(row).toBeDefined();
    expect(row?.tokenHash).toBe(await sha256Hex(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row?.userAgent).toBe('vitest-agent');
    expect(row?.country).toBe('DE');

    const validated = await validateSession(db, token, T0 + MINUTE);
    expect(validated?.user.id).toBe(user.id);
    expect(validated?.session.id).toBe(session.id);
    expect(validated?.user.role).toBe('member');
  });

  it('slides expiry at most once per hour', async () => {
    const user = await makeUser(db);
    const { token, session } = await createSession(db, user, request, T0);

    await validateSession(db, token, T0 + 30 * MINUTE);
    let [row] = await db.select().from(sessions).where(eq(sessions.id, session.id));
    expect(row?.lastUsedAt).toBe(T0);

    await validateSession(db, token, T0 + 61 * MINUTE);
    [row] = await db.select().from(sessions).where(eq(sessions.id, session.id));
    expect(row?.lastUsedAt).toBe(T0 + 61 * MINUTE);

    await validateSession(db, token, T0 + 90 * MINUTE);
    [row] = await db.select().from(sessions).where(eq(sessions.id, session.id));
    expect(row?.lastUsedAt).toBe(T0 + 61 * MINUTE);
  });

  it('never slides expiry past the 180-day absolute cap', async () => {
    const user = await makeUser(db);
    const { token, session } = await createSession(db, user, request, T0);

    const late = T0 + 179 * DAY + HOUR;
    // Simulate a session that was used recently enough to still be valid, with
    // an expiry the next slide would push past the cap.
    await db
      .update(sessions)
      .set({ lastUsedAt: late - 2 * HOUR, expiresAt: late + 30 * DAY })
      .where(eq(sessions.id, session.id))
      .run();

    const validated = await validateSession(db, token, late);
    expect(validated).not.toBeNull();
    expect(validated?.session.expiresAt).toBe(T0 + ABSOLUTE_MAX_MS);

    const [row] = await db.select().from(sessions).where(eq(sessions.id, session.id));
    expect(row?.expiresAt).toBe(T0 + ABSOLUTE_MAX_MS);

    expect(await validateSession(db, token, T0 + ABSOLUTE_MAX_MS)).toBeNull();
  });

  it('rejects revoked sessions immediately', async () => {
    const user = await makeUser(db);
    const { token, session } = await createSession(db, user, request, T0);

    await revokeSession(db, session.id, user.id, T0 + MINUTE);
    expect(await validateSession(db, token, T0 + 2 * MINUTE)).toBeNull();
  });

  it('revokes every session except the current one', async () => {
    const user = await makeUser(db);
    const first = await createSession(db, user, request, T0);
    const second = await createSession(db, user, request, T0);
    const third = await createSession(db, user, request, T0);
    expect(await listSessions(db, user.id, T0)).toHaveLength(3);

    await revokeOthers(db, user.id, first.session.id, T0 + MINUTE);
    expect(await validateSession(db, first.token, T0 + MINUTE)).not.toBeNull();
    expect(await validateSession(db, second.token, T0 + MINUTE)).toBeNull();
    expect(await validateSession(db, third.token, T0 + MINUTE)).toBeNull();
    expect(await listSessions(db, user.id, T0 + MINUTE)).toHaveLength(1);
  });

  it('revokes all sessions for a user', async () => {
    const user = await makeUser(db);
    const first = await createSession(db, user, request, T0);
    const second = await createSession(db, user, request, T0);

    await revokeAllForUser(db, user.id, T0 + MINUTE);
    expect(await validateSession(db, first.token, T0 + MINUTE)).toBeNull();
    expect(await validateSession(db, second.token, T0 + MINUTE)).toBeNull();
    expect(await listSessions(db, user.id, T0 + MINUTE)).toEqual([]);
  });

  it('rejects sessions for disabled users', async () => {
    const user = await makeUser(db);
    const { token } = await createSession(db, user, request, T0);

    await db.update(users).set({ status: 'disabled' }).where(eq(users.id, user.id)).run();
    expect(await validateSession(db, token, T0 + MINUTE)).toBeNull();
  });

  it('reflects a role change on the next request', async () => {
    const user = await makeUser(db, { role: 'member' });
    const { token } = await createSession(db, user, request, T0);
    expect((await validateSession(db, token, T0 + MINUTE))?.user.role).toBe('member');

    await db.update(users).set({ role: 'admin' }).where(eq(users.id, user.id)).run();
    expect((await validateSession(db, token, T0 + 2 * MINUTE))?.user.role).toBe('admin');
  });
});
