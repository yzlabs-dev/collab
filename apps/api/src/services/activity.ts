import {
  ACTIVITY_AUDIENCE_BY_TYPE,
  ACTIVITY_PAYLOAD_KEYS,
  ACTIVITY_PAYLOAD_SCHEMAS,
  createIdGenerator,
  type ActivityAudience,
  type ActivityEventType,
} from '@collab/shared';
import type { BatchItem } from 'drizzle-orm/batch';
import { and, isNull, lt } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import { activityEvents } from '../db/schema';
import type { Env } from '../env';

const ids = createIdGenerator();

export interface ActivityInput {
  type: ActivityEventType;
  actorId?: string | null;
  projectId?: string | null;
  entityType: string;
  entityId: string;
  audience?: ActivityAudience;
  audienceUserId?: string | null;
  payload?: Record<string, unknown>;
}

export interface PreparedActivity {
  id: string;
  insert: BatchItem<'sqlite'>;
}

/**
 * Validates an activity payload. Project-audience events may carry only the
 * keys allow-listed for their type, so private content cannot leak into the
 * project feed through an extra field.
 */
export function assertActivityPayload(
  type: ActivityEventType,
  payload: Record<string, unknown> = {},
  audience: ActivityAudience,
): void {
  const parsed = ACTIVITY_PAYLOAD_SCHEMAS[type].safeParse(payload);
  if (!parsed.success) {
    throw new Error(`Invalid payload for ${type}: ${parsed.error.message}`);
  }
  if (audience === 'project') {
    const allowed = ACTIVITY_PAYLOAD_KEYS[type];
    for (const key of Object.keys(payload)) {
      if (!allowed.includes(key)) {
        throw new Error(`Payload key "${key}" is not allowed for project activities`);
      }
    }
  }
}

/**
 * Builds the insert for an activity event. Batch `insert` with the mutation it
 * describes, then pass the id to `flushActivity` after the batch commits.
 */
export function emitActivity(env: Env, _ctx: unknown, event: ActivityInput): PreparedActivity {
  const audience = event.audience ?? ACTIVITY_AUDIENCE_BY_TYPE[event.type][0];
  if (!audience) {
    throw new Error(`No audience for ${event.type}`);
  }
  assertActivityPayload(event.type, event.payload ?? {}, audience);
  if (audience === 'project' && !event.projectId) {
    throw new Error('Project-audience activities require projectId');
  }
  if (audience === 'user' && !event.audienceUserId) {
    throw new Error('User-audience activities require audienceUserId');
  }

  const id = ids.ulid();
  const db = createDb(env.DB);
  const insert = db.insert(activityEvents).values({
    id,
    type: event.type,
    actorId: event.actorId ?? null,
    projectId: event.projectId ?? null,
    entityType: event.entityType,
    entityId: event.entityId,
    audience,
    audienceUserId: event.audienceUserId ?? null,
    payload: JSON.stringify(event.payload ?? {}),
    createdAt: Date.now(),
  });
  return { id, insert };
}

/** Enqueues ids to the event bus. Only call after the containing batch commits. */
export async function flushActivity(env: Env, _ctx: unknown, eventIds: string[]): Promise<void> {
  if (eventIds.length === 0) return;
  await env.Q_EVENTS.sendBatch(eventIds.map((id) => ({ body: { activityEventId: id } })));
}

/**
 * Batches the caller's statements with one activity insert per event, then
 * enqueues only after the batch succeeds.
 */
export async function withActivity(
  env: Env,
  ctx: ExecutionContext,
  db: Database,
  statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]],
  events: ActivityInput[],
): Promise<string[]> {
  const prepared = events.map((event) => emitActivity(env, ctx, event));
  const inserts = prepared.map((item) => item.insert);
  await db.batch([...statements, ...inserts] as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  const eventIds = prepared.map((item) => item.id);
  await flushActivity(env, ctx, eventIds);
  return eventIds;
}

/** Activity events older than `olderThan` that no consumer has processed yet. */
export async function pendingActivityIds(
  db: Database,
  olderThan: number,
  limit = 100,
): Promise<string[]> {
  const rows = await db
    .select({ id: activityEvents.id })
    .from(activityEvents)
    .where(and(isNull(activityEvents.processedAt), lt(activityEvents.createdAt, olderThan)))
    .limit(limit);
  return rows.map((row) => row.id);
}
