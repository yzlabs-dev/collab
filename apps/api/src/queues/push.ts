import type { NotificationType } from '@collab/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { createDb } from '../db/client';
import { notifications, pushSubscriptions } from '../db/schema';
import type { Env } from '../env';
import { createPushGateway } from '../lib/push/gateway';
import { buildPushPayload } from '../lib/push/payload';
import {
  disableSubscription,
  isPushDelivered,
  markPushDelivered,
  markSubscriptionSuccess,
  recordSubscriptionFailure,
} from '../lib/push/store';
import { classifyPushResult, type PushGateway } from '../lib/push/types';
import type { PushJob } from '../services/notifications/push';
import type { QueueHandler } from './index';

/** After this many attempts a job is acknowledged and logged as dropped. */
export const MAX_PUSH_ATTEMPTS = 5;

export type PushOutcome = 'done' | 'retry' | 'skipped';

function retryDelaySeconds(attempts: number): number {
  return Math.min(30 * 2 ** Math.max(0, attempts - 1), 900);
}

/** Fetch/encryption errors must not leak the subscription endpoint into logs. */
function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'unknown';
  return message.replace(/https?:\/\/\S+/g, '[endpoint]');
}

/**
 * Sends one notification to every active device of its recipient
 * (`NOTIFICATIONS_AND_EVENTS.md` §5.2).
 *
 * Idempotency: successful deliveries are recorded in KV per
 * `(notificationId, subscriptionId)`, so a replayed queue message only retries
 * the devices that have not received it yet. Terminal 4xx results are also
 * recorded so their `failure_count` is incremented once.
 *
 * Returns `retry` when at least one device returned `429`/`5xx` or the network
 * failed; the caller decides when to retry.
 */
export async function processPushJob(
  env: Env,
  job: PushJob,
  gateway: PushGateway,
  now = Date.now(),
): Promise<PushOutcome> {
  const db = createDb(env.DB);
  const notification = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.id, job.notificationId), eq(notifications.userId, job.userId)))
    .get();
  if (!notification) {
    return 'skipped';
  }

  const subscriptions = await db
    .select()
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, job.userId), isNull(pushSubscriptions.disabledAt)))
    .all();
  if (subscriptions.length === 0) {
    return 'skipped';
  }

  const payload = JSON.stringify(
    buildPushPayload({ ...notification, type: notification.type as NotificationType }),
  );
  let delivered = false;
  let retry = false;

  for (const subscription of subscriptions) {
    if (await isPushDelivered(env, job.notificationId, subscription.id)) {
      continue;
    }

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
    } catch {
      // Network/encryption failures are retried; the queue bounds attempts.
      retry = true;
      continue;
    }

    switch (classifyPushResult(status)) {
      case 'success':
        await markSubscriptionSuccess(env, subscription.id, now);
        await markPushDelivered(env, job.notificationId, subscription.id);
        delivered = true;
        break;
      case 'disable':
        await disableSubscription(env, subscription.id, now);
        break;
      case 'failure':
        await recordSubscriptionFailure(env, subscription.id, now);
        await markPushDelivered(env, job.notificationId, subscription.id);
        break;
      case 'retry':
        retry = true;
        break;
    }
  }

  if (delivered) {
    await db
      .update(notifications)
      .set({ pushSentAt: now })
      .where(and(eq(notifications.id, job.notificationId), isNull(notifications.pushSentAt)))
      .run();
  }

  return retry ? 'retry' : 'done';
}

function isPushJob(body: unknown): body is PushJob {
  if (typeof body !== 'object' || body === null) {
    return false;
  }
  const candidate = body as { notificationId?: unknown; userId?: unknown };
  return typeof candidate.notificationId === 'string' && typeof candidate.userId === 'string';
}

/** `Q_PUSH` consumer. Each message is independently acked or retried. */
export const pushQueueHandler: QueueHandler = async (batch, env) => {
  const gateway = createPushGateway(env);
  if (!gateway) {
    console.warn(JSON.stringify({ level: 'warn', event: 'push_not_configured' }));
    for (const message of batch.messages) {
      message.ack();
    }
    return;
  }

  for (const message of batch.messages) {
    if (!isPushJob(message.body)) {
      console.warn(JSON.stringify({ level: 'warn', event: 'push_job_invalid' }));
      message.ack();
      continue;
    }

    try {
      const outcome = await processPushJob(env, message.body, gateway);
      if (outcome === 'retry' && message.attempts < MAX_PUSH_ATTEMPTS) {
        message.retry({ delaySeconds: retryDelaySeconds(message.attempts) });
      } else {
        if (outcome === 'retry') {
          console.warn(
            JSON.stringify({
              level: 'warn',
              event: 'push_delivery_dropped',
              notificationId: message.body.notificationId,
              attempts: message.attempts,
            }),
          );
        }
        message.ack();
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'push_delivery_failed',
          notificationId: message.body.notificationId,
          message: safeErrorMessage(error),
        }),
      );
      if (message.attempts >= MAX_PUSH_ATTEMPTS) {
        message.ack();
      } else {
        message.retry({ delaySeconds: retryDelaySeconds(message.attempts) });
      }
    }
  }
};
