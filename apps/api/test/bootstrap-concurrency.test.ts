import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { channelMembers, channels, users } from '../src/db/schema';
import { ensureBootstrap } from '../src/services/bootstrap';

const d1 = (env as unknown as { DB: D1Database }).DB;
const db = createDb(d1);

describe('ensureBootstrap concurrency', () => {
  it('concurrent calls create exactly one admin, #general and membership', async () => {
    await Promise.all(
      Array.from({ length: 8 }, () =>
        ensureBootstrap({ DB: d1, BOOTSTRAP_ADMIN_EMAIL: 'race@example.com' }),
      ),
    );

    expect(await db.select().from(users)).toHaveLength(1);
    expect(await db.select().from(channels)).toHaveLength(1);
    expect(await db.select().from(channelMembers)).toHaveLength(1);
  });
});
