import { AppError, createIdGenerator, type PushSubscriptionInput } from '@collab/shared';
import { and, desc, eq, isNotNull, isNull, or } from 'drizzle-orm';
import { createDb } from '../db/client';
import { pushSubscriptions, type PushSubscriptionRow } from '../db/schema';
import type { Env } from '../env';
import { base64UrlToBytes } from '../lib/push/encoding';
import { buildTestPushPayload } from '../lib/push/payload';
import { createPushGateway } from '../lib/push/gateway';
import {
  disableSubscription,
  markSubscriptionSuccess,
  recordSubscriptionFailure,
} from '../lib/push/store';
import { classifyPushResult, type PushGateway } from '../lib/push/types';

const ids = createIdGenerator();

const INVALID_KEYS = 'Invalid push subscription keys';

/**
 * Validates the browser-provided encryption material before storing it:
 * `p256dh` is an uncompressed P-256 point (65 bytes) and `auth` is the
 * 16-byte subscription secret. The point is imported so off-curve keys fail
 * here rather than at send time.
 */
export async function validateSubscriptionKeys(keys: PushSubscriptionInput['keys']): Promise<void> {
  let p256dh: Uint8Array<ArrayBuffer>;
  let auth: Uint8Array<ArrayBuffer>;
  try {
    p256dh = base64UrlToBytes(keys.p256dh);
    auth = base64UrlToBytes(keys.auth);
  } catch {
    throw new AppError('validation_failed', INVALID_KEYS);
  }
  if (p256dh.length !== 65 || p256dh[0] !== 0x04 || auth.length !== 16) {
    throw new AppError('validation_failed', INVALID_KEYS);
  }
  try {
    await crypto.subtle.importKey('raw', p256dh, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  } catch {
    throw new AppError('validation_failed', INVALID_KEYS);
  }
}

/**
 * Upserts by endpoint (`docs/API_SPEC.md` §14). A device that re-subscribes
 * updates its keys, moves to the current session and is re-enabled. A
 * subscription disabled by a previous user’s logout can be claimed by the
 * current user of that browser; an active row owned by another user stays
 * not found so it cannot be probed.
 */
export async function registerPushSubscription(
  env: Env,
  userId: string,
  sessionId: string,
  input: PushSubscriptionInput,
  requestUserAgent: string | null,
  now = Date.now(),
): Promise<{ id: string }> {
  await validateSubscriptionKeys(input.keys);

  const userAgent = (input.userAgent ?? requestUserAgent)?.slice(0, 255) ?? null;
  const [row] = await createDb(env.DB)
    .insert(pushSubscriptions)
    .values({
      id: ids.ulid(),
      userId,
      sessionId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent,
      createdAt: now,
      lastSuccessAt: null,
      failureCount: 0,
      disabledAt: null,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        userId,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent,
        sessionId,
        disabledAt: null,
        failureCount: 0,
      },
      setWhere: or(eq(pushSubscriptions.userId, userId), isNotNull(pushSubscriptions.disabledAt)),
    })
    .returning({ id: pushSubscriptions.id, userId: pushSubscriptions.userId })
    .all();

  if (!row || row.userId !== userId) {
    throw new AppError('not_found');
  }
  return { id: row.id };
}

/** Deletes one of the actor’s subscriptions. Other users’ rows are invisible. */
export async function removePushSubscription(
  env: Env,
  userId: string,
  subscriptionId: string,
): Promise<void> {
  const rows = await createDb(env.DB)
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.id, subscriptionId), eq(pushSubscriptions.userId, userId)))
    .returning({ id: pushSubscriptions.id })
    .all();
  if (rows.length === 0) {
    throw new AppError('not_found');
  }
}

/** Active (non-disabled) subscriptions for one user. */
export async function activePushSubscriptions(
  env: Env,
  userId: string,
): Promise<PushSubscriptionRow[]> {
  return createDb(env.DB)
    .select()
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), isNull(pushSubscriptions.disabledAt)))
    .all();
}

/**
 * Subscribed devices shown in notification settings. Never exposes endpoints
 * or keys; `current` marks the device making the request.
 */
export interface PushSubscriptionSummary {
  id: string;
  userAgent: string | null;
  createdAt: number;
  current: boolean;
}

export async function listPushSubscriptions(
  env: Env,
  userId: string,
  sessionId: string,
): Promise<PushSubscriptionSummary[]> {
  const rows = await createDb(env.DB)
    .select({
      id: pushSubscriptions.id,
      userAgent: pushSubscriptions.userAgent,
      createdAt: pushSubscriptions.createdAt,
      sessionId: pushSubscriptions.sessionId,
    })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), isNull(pushSubscriptions.disabledAt)))
    .orderBy(desc(pushSubscriptions.createdAt))
    .all();

  return rows.map((row) => ({
    id: row.id,
    userAgent: row.userAgent,
    createdAt: row.createdAt,
    current: row.sessionId === sessionId,
  }));
}

export interface TestPushDeps {
  gateway?: PushGateway;
  now?: () => number;
}

/**
 * `POST /push/test`: sends one synthetic notification to the caller’s own
 * devices. Delivery results use the same result handling as the queue
 * consumer, but 429/5xx are not retried inside the request.
 */
export async function sendTestPush(
  env: Env,
  userId: string,
  deps: TestPushDeps = {},
): Promise<{ sent: number }> {
  const gateway = deps.gateway ?? createPushGateway(env);
  if (!gateway) {
    throw new AppError('not_found', 'Push is not configured');
  }

  const now = deps.now?.() ?? Date.now();
  const subscriptions = await activePushSubscriptions(env, userId);
  const payload = JSON.stringify(buildTestPushPayload(ids.ulid()));
  let sent = 0;

  for (const subscription of subscriptions) {
    let status: number;
    try {
      ({ status } = await gateway.send(
        {
          endpoint: subscription.endpoint,
          p256dh: subscription.p256dh,
          auth: subscription.auth,
        },
        payload,
      ));
    } catch (cause) {
      // Sanitised: the endpoint and keys must never reach the logs.
      console.warn(
        JSON.stringify({
          event: 'push.test.send_failed',
          subscriptionId: subscription.id,
          error: cause instanceof Error ? cause.name : 'unknown',
        }),
      );
      continue;
    }

    switch (classifyPushResult(status)) {
      case 'success':
        await markSubscriptionSuccess(env, subscription.id, now);
        sent += 1;
        break;
      case 'disable':
        await disableSubscription(env, subscription.id, now);
        break;
      case 'failure':
        await recordSubscriptionFailure(env, subscription.id, now);
        break;
      case 'retry':
        break;
    }
  }

  return { sent };
}
