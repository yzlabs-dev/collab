import { createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { purgeExpiredActivity } from '../src/cron/activity-retention';
import { createDb } from '../src/db/client';
import { activityEvents } from '../src/db/schema';
import type { Env } from '../src/env';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const ids = createIdGenerator();
const DAY = 24 * 60 * 60 * 1000;

async function insertEvent(createdAt: number): Promise<string> {
  const id = ids.ulid();
  await db
    .insert(activityEvents)
    .values({
      id,
      type: 'user.enabled',
      actorId: null,
      projectId: null,
      entityType: 'user',
      entityId: ids.ulid(),
      audience: 'admins',
      audienceUserId: null,
      payload: '{}',
      createdAt,
      processedAt: null,
    })
    .run();
  return id;
}

describe('activity retention', () => {
  it('deletes events older than 365 days and keeps recent ones', async () => {
    const now = Date.now();
    const expired = await insertEvent(now - 366 * DAY);
    const recent = await insertEvent(now - 364 * DAY);

    const deleted = await purgeExpiredActivity(bindings, now);
    expect(deleted).toBeGreaterThanOrEqual(1);

    expect(await db.select().from(activityEvents).where(eq(activityEvents.id, expired)).get()).toBe(
      undefined,
    );
    expect(
      await db.select().from(activityEvents).where(eq(activityEvents.id, recent)).get(),
    ).toBeDefined();
  });
});
