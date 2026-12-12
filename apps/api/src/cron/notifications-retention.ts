import { lt } from 'drizzle-orm';
import { createDb } from '../db/client';
import { notifications } from '../db/schema';
import type { Env } from '../env';

/** Notifications are retained for 180 days (`docs/NOTIFICATIONS_AND_EVENTS.md`). */
export const NOTIFICATION_RETENTION_DAYS = 180;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Deletes notifications older than the retention window. Idempotent. */
export async function purgeExpiredNotifications(env: Env, now = Date.now()): Promise<number> {
  const cutoff = now - NOTIFICATION_RETENTION_DAYS * DAY_MS;
  const result = await createDb(env.DB)
    .delete(notifications)
    .where(lt(notifications.createdAt, cutoff))
    .run();
  return result.meta.changes ?? 0;
}
