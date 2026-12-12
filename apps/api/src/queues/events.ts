import { and, eq, isNull } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import { activityEvents } from '../db/schema';
import type { Env } from '../env';
import { notificationEventHandler } from '../services/notifications/pipeline';
import type { QueueHandler } from './index';

export interface ActivityEventRecord {
  id: string;
  type: string;
  actorId: string | null;
  projectId: string | null;
  entityType: string;
  entityId: string;
  audience: 'project' | 'user' | 'admins';
  audienceUserId: string | null;
  payload: Record<string, unknown>;
  createdAt: number;
}

export type ActivityHandler = (event: ActivityEventRecord, env: Env) => Promise<void>;

/**
 * Notification/fan-out handlers. The notification pipeline is the sole
 * consumer today; feed-only events resolve to zero notifications.
 */
export const activityHandlers: ActivityHandler[] = [notificationEventHandler];

function parsePayload(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Processes one activity event idempotently. Returns true when handlers ran,
 * false when the event was missing or already processed.
 */
export async function processActivityEvent(
  env: Env,
  id: string,
  db: Database = createDb(env.DB),
): Promise<boolean> {
  const row = await db.select().from(activityEvents).where(eq(activityEvents.id, id)).get();
  if (!row || row.processedAt !== null) {
    return false;
  }

  const event: ActivityEventRecord = {
    id: row.id,
    type: row.type,
    actorId: row.actorId,
    projectId: row.projectId,
    entityType: row.entityType,
    entityId: row.entityId,
    audience: row.audience,
    audienceUserId: row.audienceUserId,
    payload: parsePayload(row.payload),
    createdAt: row.createdAt,
  };

  for (const handler of activityHandlers) {
    await handler(event, env);
  }

  const marked = await db
    .update(activityEvents)
    .set({ processedAt: Date.now() })
    .where(and(eq(activityEvents.id, id), isNull(activityEvents.processedAt)))
    .returning({ id: activityEvents.id })
    .all();
  return marked.length > 0;
}

export const eventsQueueHandler: QueueHandler = async (batch, env) => {
  for (const message of batch.messages) {
    const body = message.body as { activityEventId?: unknown } | null;
    if (!body || typeof body.activityEventId !== 'string') {
      message.ack();
      continue;
    }
    try {
      await processActivityEvent(env, body.activityEventId);
      message.ack();
    } catch (error) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'activity_event_failed',
          activityEventId: body.activityEventId,
          message: error instanceof Error ? error.message : 'unknown',
        }),
      );
      message.retry({ delaySeconds: 30 });
    }
  }
};
