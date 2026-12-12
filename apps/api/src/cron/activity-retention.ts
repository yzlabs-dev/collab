import { lt } from 'drizzle-orm';
import { createDb } from '../db/client';
import { activityEvents } from '../db/schema';
import type { Env } from '../env';

/** Activity events are retained for one year (`NOTIFICATIONS_AND_EVENTS.md` §9). */
export const ACTIVITY_RETENTION_DAYS = 365;

/** Deletes activity events older than the retention window. Idempotent. */
export async function purgeExpiredActivity(env: Env, now = Date.now()): Promise<number> {
  const cutoff = now - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const result = await createDb(env.DB)
    .delete(activityEvents)
    .where(lt(activityEvents.createdAt, cutoff))
    .run();
  return result.meta.changes ?? 0;
}
