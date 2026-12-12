import { ACTIVITY_EVENT_TYPES, createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { retryUnprocessedActivity } from '../src/cron/activity-retry';
import { createDb } from '../src/db/client';
import { activityEvents, users } from '../src/db/schema';
import type { Env } from '../src/env';
import {
  assertActivityPayload,
  emitActivity,
  withActivity,
  type ActivityInput,
} from '../src/services/activity';
import { activityHandlers, processActivityEvent, type ActivityHandler } from '../src/queues/events';
import { makeUser } from './factories';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;
const ids = createIdGenerator();

function fakeQueue() {
  const sent: unknown[] = [];
  const queue = {
    sent,
    send: async (body: unknown) => {
      sent.push(body);
    },
    sendBatch: async (messages: Iterable<{ body: unknown }>) => {
      for (const message of messages) sent.push(message.body);
    },
  } as unknown as Queue;
  return { queue, sent };
}

function makeEnv(queue: Queue): Env {
  return { ...bindings, Q_EVENTS: queue } as Env;
}

function activity(overrides: Partial<ActivityInput> = {}): ActivityInput {
  return {
    type: 'project.created',
    actorId: null,
    projectId: 'p1',
    entityType: 'project',
    entityId: 'p1',
    payload: { name: 'Alpha' },
    ...overrides,
  };
}

afterEach(() => {
  activityHandlers.length = 0;
});

describe('activity catalog and payload guard', () => {
  it('lists every catalog type once', () => {
    expect(ACTIVITY_EVENT_TYPES).toHaveLength(28);
    expect(new Set(ACTIVITY_EVENT_TYPES).size).toBe(ACTIVITY_EVENT_TYPES.length);
  });

  it('rejects extra fields on project-audience payloads', () => {
    expect(() =>
      assertActivityPayload('task.created', { title: 'Secret', privateNote: 'leak' }, 'project'),
    ).toThrow(/not allowed|Invalid payload/);
    expect(() => assertActivityPayload('task.created', { title: 'Plan' }, 'project')).not.toThrow();
  });

  it('rejects unknown payload fields even for admins audiences', () => {
    expect(() => assertActivityPayload('invite.created', {}, 'admins')).toThrow(/Invalid payload/);
  });

  it('requires an audience user for user-audience events', () => {
    expect(() =>
      emitActivity(makeEnv(fakeQueue().queue), ctx, {
        type: 'dm.message',
        entityType: 'message',
        entityId: 'm1',
        payload: { channelId: 'c1', messageId: 'm1' },
      }),
    ).toThrow(/audienceUserId/);
  });
});

describe('withActivity', () => {
  it('commits the mutation and the activity row together, then enqueues', async () => {
    const { queue, sent } = fakeQueue();
    const envWithQueue = makeEnv(queue);
    const userId = ids.ulid();
    const now = Date.now();

    const eventIds = await withActivity(
      envWithQueue,
      ctx,
      db,
      [
        db.insert(users).values({
          id: userId,
          email: `activity-${userId.toLowerCase()}@example.com`,
          name: 'Actor',
          role: 'member',
          status: 'active',
          timezone: 'UTC',
          createdAt: now,
          updatedAt: now,
        }),
      ],
      [activity({ actorId: userId, entityType: 'project', entityId: 'p1' })],
    );

    expect(await db.select().from(users).where(eq(users.id, userId))).toHaveLength(1);
    const events = await db.select().from(activityEvents);
    expect(events).toHaveLength(1);
    expect(events[0]?.processedAt).toBeNull();
    expect(sent).toEqual([{ activityEventId: eventIds[0] }]);
  });

  it('does not enqueue when the batch fails', async () => {
    const { queue, sent } = fakeQueue();
    const envWithQueue = makeEnv(queue);
    const user = await makeUser(db);

    await expect(
      withActivity(
        envWithQueue,
        ctx,
        db,
        [db.insert(users).values(user)],
        [activity({ projectId: 'p1' })],
      ),
    ).rejects.toThrow();
    expect(sent).toHaveLength(0);
  });
});

describe('events consumer', () => {
  it('runs handlers once per event and marks it processed', async () => {
    const { queue } = fakeQueue();
    const envWithQueue = makeEnv(queue);
    const prepared = emitActivity(envWithQueue, ctx, activity({ projectId: 'p1' }));
    await db.batch([prepared.insert]);

    const handler = vi.fn<ActivityHandler>(async () => {});
    activityHandlers.push(handler);

    expect(await processActivityEvent(envWithQueue, prepared.id)).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(await processActivityEvent(envWithQueue, prepared.id)).toBe(false);
    expect(handler).toHaveBeenCalledTimes(1);

    const row = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.id, prepared.id))
      .get();
    expect(row?.processedAt).toBeTypeOf('number');
  });

  it('retries without marking when a handler throws', async () => {
    const { queue } = fakeQueue();
    const envWithQueue = makeEnv(queue);
    const prepared = emitActivity(envWithQueue, ctx, activity({ projectId: 'p1' }));
    await db.batch([prepared.insert]);

    activityHandlers.push(async () => {
      throw new Error('boom');
    });

    await expect(processActivityEvent(envWithQueue, prepared.id)).rejects.toThrow('boom');
    const row = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.id, prepared.id))
      .get();
    expect(row?.processedAt).toBeNull();
  });
});

describe('activity retry cron', () => {
  it('re-enqueues only unprocessed events older than five minutes', async () => {
    const { queue, sent } = fakeQueue();
    const envWithQueue = makeEnv(queue);
    const now = Date.now();
    const old = emitActivity(envWithQueue, ctx, activity({ projectId: 'p1' }));
    const recent = emitActivity(envWithQueue, ctx, activity({ projectId: 'p2' }));
    const processed = emitActivity(envWithQueue, ctx, activity({ projectId: 'p3' }));

    await db.batch([old.insert, recent.insert, processed.insert]);
    await db
      .update(activityEvents)
      .set({ createdAt: now - 10 * 60 * 1000 })
      .where(eq(activityEvents.id, old.id));
    await db
      .update(activityEvents)
      .set({ processedAt: now })
      .where(eq(activityEvents.id, processed.id));

    const count = await retryUnprocessedActivity(envWithQueue);
    expect(count).toBe(1);
    expect(sent).toEqual([{ activityEventId: old.id }]);
  });
});
