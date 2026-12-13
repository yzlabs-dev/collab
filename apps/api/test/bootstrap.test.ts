import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { channelMembers, channels, users } from '../src/db/schema';
import { ensureBootstrap, joinWorkspaceGeneral } from '../src/services/bootstrap';
import { makeUser } from './factories';

const d1 = (env as unknown as { DB: D1Database }).DB;
const db = createDb(d1);
const baseEnv = { DB: d1, BOOTSTRAP_ADMIN_EMAIL: '  Admin@Example.COM ' };

describe('ensureBootstrap', () => {
  it('creates the first admin, #general and their membership on an empty DB', async () => {
    await ensureBootstrap(baseEnv);

    const userRows = await db.select().from(users);
    expect(userRows).toHaveLength(1);
    const admin = userRows[0]!;
    expect(admin.email).toBe('admin@example.com');
    expect(admin.name).toBe('admin');
    expect(admin.role).toBe('admin');
    expect(admin.status).toBe('active');
    // The workspace is India-based; a UTC default shifted due dates and
    // reminders by 5h30m for every new account.
    expect(admin.timezone).toBe('Asia/Kolkata');

    const channelRows = await db.select().from(channels);
    expect(channelRows).toHaveLength(1);
    const general = channelRows[0]!;
    expect(general.kind).toBe('workspace');
    expect(general.name).toBe('general');
    expect(general.projectId).toBeNull();
    expect(general.createdBy).toBe(admin.id);

    const members = await db.select().from(channelMembers);
    expect(members).toEqual([expect.objectContaining({ channelId: general.id, userId: admin.id })]);
  });

  it('is idempotent when re-run', async () => {
    await ensureBootstrap(baseEnv);
    await ensureBootstrap(baseEnv);

    expect(await db.select().from(users)).toHaveLength(1);
    expect(await db.select().from(channels)).toHaveLength(1);
    expect(await db.select().from(channelMembers)).toHaveLength(1);
  });

  it('joins additional users to #general without duplicates', async () => {
    const member = await makeUser(db);
    const general = await joinWorkspaceGeneral(db, member.id);
    expect(general?.name).toBe('general');

    await joinWorkspaceGeneral(db, member.id);
    const rows = await db.select().from(channelMembers).where(eq(channelMembers.userId, member.id));
    expect(rows).toHaveLength(1);
  });
});
