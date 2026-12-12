import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { channels, users } from '../src/db/schema';
import { ensureBootstrap } from '../src/services/bootstrap';
import { makeUser } from './factories';

const d1 = (env as unknown as { DB: D1Database }).DB;
const db = createDb(d1);

describe('ensureBootstrap with existing users', () => {
  it('does nothing when users already exist', async () => {
    const existing = await makeUser(db, { email: 'member@example.com', role: 'member' });

    await ensureBootstrap({ DB: d1, BOOTSTRAP_ADMIN_EMAIL: 'admin@example.com' });

    const userRows = await db.select().from(users);
    expect(userRows).toHaveLength(1);
    expect(userRows[0]?.id).toBe(existing.id);
    expect(userRows[0]?.role).toBe('member');
    expect(await db.select().from(channels)).toHaveLength(0);
  });
});
