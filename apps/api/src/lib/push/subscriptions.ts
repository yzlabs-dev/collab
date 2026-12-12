import { and, eq, isNull, lt } from 'drizzle-orm';
import { createDb } from '../../db/client';
import { pushSubscriptions } from '../../db/schema';
import type { Env } from '../../env';

/** Disabled subscriptions are purged after this window (`ARCHITECTURE.md` cron). */
export const PUSH_SUBSCRIPTION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Disables every subscription linked to a revoked session. Idempotent. */
export async function disablePushSubscriptionsForSession(
  env: Env,
  sessionId: string,
  now = Date.now(),
): Promise<number> {
  const rows = await createDb(env.DB)
    .update(pushSubscriptions)
    .set({ disabledAt: now })
    .where(and(eq(pushSubscriptions.sessionId, sessionId), isNull(pushSubscriptions.disabledAt)))
    .returning({ id: pushSubscriptions.id })
    .all();
  return rows.length;
}

/** Disables every subscription of a disabled user. Idempotent. */
export async function disablePushSubscriptionsForUser(
  env: Env,
  userId: string,
  now = Date.now(),
): Promise<number> {
  const rows = await createDb(env.DB)
    .update(pushSubscriptions)
    .set({ disabledAt: now })
    .where(and(eq(pushSubscriptions.userId, userId), isNull(pushSubscriptions.disabledAt)))
    .returning({ id: pushSubscriptions.id })
    .all();
  return rows.length;
}

/** Hourly cron: deletes subscriptions that have been disabled for over 30 days. */
export async function pruneDisabledPushSubscriptions(env: Env, now = Date.now()): Promise<number> {
  const cutoff = now - PUSH_SUBSCRIPTION_RETENTION_MS;
  const rows = await createDb(env.DB)
    .delete(pushSubscriptions)
    .where(lt(pushSubscriptions.disabledAt, cutoff))
    .returning({ id: pushSubscriptions.id })
    .all();
  return rows.length;
}
