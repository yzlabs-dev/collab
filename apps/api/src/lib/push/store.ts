import { and, eq, sql } from 'drizzle-orm';
import { createDb } from '../../db/client';
import { pushSubscriptions } from '../../db/schema';
import type { Env } from '../../env';

/** A subscription is disabled after this many permanent 4xx responses. */
export const PUSH_MAX_FAILURES = 5;

/** Successful delivery bookkeeping: `last_success_at` + reset failure count. */
export async function markSubscriptionSuccess(
  env: Env,
  subscriptionId: string,
  now = Date.now(),
): Promise<void> {
  await createDb(env.DB)
    .update(pushSubscriptions)
    .set({ lastSuccessAt: now, failureCount: 0 })
    .where(eq(pushSubscriptions.id, subscriptionId))
    .run();
}

/** `404`/`410`: the endpoint is gone. Disables that subscription only. */
export async function disableSubscription(
  env: Env,
  subscriptionId: string,
  now = Date.now(),
): Promise<void> {
  await createDb(env.DB)
    .update(pushSubscriptions)
    .set({ disabledAt: now })
    .where(
      and(eq(pushSubscriptions.id, subscriptionId), sql`${pushSubscriptions.disabledAt} is null`),
    )
    .run();
}

/**
 * Other 4xx responses increment `failure_count` and disable the subscription
 * once the count reaches {@link PUSH_MAX_FAILURES}. One atomic UPDATE so two
 * queue attempts cannot lose an increment.
 */
export async function recordSubscriptionFailure(
  env: Env,
  subscriptionId: string,
  now = Date.now(),
): Promise<void> {
  const db = createDb(env.DB);
  await db
    .update(pushSubscriptions)
    .set({
      failureCount: sql`${pushSubscriptions.failureCount} + 1`,
      disabledAt: sql`case when ${pushSubscriptions.failureCount} + 1 >= ${PUSH_MAX_FAILURES} then ${now} else ${pushSubscriptions.disabledAt} end`,
    })
    .where(eq(pushSubscriptions.id, subscriptionId))
    .run();
}

const DELIVERY_TTL_SECONDS = 24 * 60 * 60;

function deliveryKey(notificationId: string, subscriptionId: string): string {
  return `push-delivery:${notificationId}:${subscriptionId}`;
}

/**
 * At-least-once queues can replay a `Q_PUSH` message. KV markers make delivery
 * idempotent per `(notificationId, subscriptionId)` for a day; the push
 * service and service worker additionally coalesce by `tag`.
 */
export async function isPushDelivered(
  env: Env,
  notificationId: string,
  subscriptionId: string,
): Promise<boolean> {
  return (await env.KV.get(deliveryKey(notificationId, subscriptionId))) !== null;
}

export async function markPushDelivered(
  env: Env,
  notificationId: string,
  subscriptionId: string,
): Promise<void> {
  await env.KV.put(deliveryKey(notificationId, subscriptionId), '1', {
    expirationTtl: DELIVERY_TTL_SECONDS,
  });
}
