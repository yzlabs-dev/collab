import { createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import {
  notifications,
  pushSubscriptions,
  type PushSubscriptionRow,
  type UserRow,
} from '../src/db/schema';
import type { Env } from '../src/env';
import { FakePushGateway } from '../src/lib/push/gateway';
import type { PushMessagePayload } from '../src/lib/push/payload';
import { pruneDisabledPushSubscriptions } from '../src/lib/push/subscriptions';
import { processPushJob } from '../src/queues/push';
import { sendTestPush } from '../src/services/push';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const origin = 'http://localhost:8787';
const ids = createIdGenerator();

const P256DH =
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const AUTH = 'BTBZMqHH6r4Tts7J_aSIgg';

let run = 0;

interface Actor {
  user: UserRow;
  sessionId: string;
}

async function actor(): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `push-consumer-${Date.now()}-${run}@example.com`,
    name: `Push Consumer ${run}`,
  });
  const { session } = await createSession(db, user, new Request(origin));
  return { user, sessionId: session.id };
}

async function seedNotification(
  userId: string,
  overrides: Partial<typeof notifications.$inferInsert> = {},
): Promise<string> {
  const id = ids.ulid();
  await db.insert(notifications).values({
    id,
    userId,
    type: 'mention',
    critical: true,
    projectId: null,
    entityType: 'message',
    entityId: ids.ulid(),
    actorId: null,
    title: 'Someone mentioned you',
    body: 'Hello there',
    url: '/chat/01J0000000000000000000000A',
    dedupeKey: null,
    createdAt: Date.now(),
    readAt: null,
    acknowledgedAt: null,
    pushSentAt: null,
    escalationDueAt: null,
    emailSentAt: null,
    ...overrides,
  });
  return id;
}

async function seedSubscription(
  userId: string,
  sessionId: string,
  overrides: Partial<typeof pushSubscriptions.$inferInsert> = {},
): Promise<PushSubscriptionRow> {
  const id = ids.ulid();
  await db.insert(pushSubscriptions).values({
    id,
    userId,
    sessionId,
    endpoint: `https://push.example.net/send/${ids.ulid()}`,
    p256dh: P256DH,
    auth: AUTH,
    userAgent: 'Test Browser',
    createdAt: Date.now(),
    lastSuccessAt: null,
    failureCount: 0,
    disabledAt: null,
    ...overrides,
  });
  const row = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.id, id)).get();
  if (!row) throw new Error('subscription insert failed');
  return row;
}

async function notificationRow(id: string) {
  return db.select().from(notifications).where(eq(notifications.id, id)).get();
}

async function subscriptionRow(id: string) {
  return db.select().from(pushSubscriptions).where(eq(pushSubscriptions.id, id)).get();
}

const NOW = 1_800_000_000_000;

describe('Q_PUSH consumer', () => {
  it('sends to every active device and records success', async () => {
    const owner = await actor();
    const notificationId = await seedNotification(owner.user.id, { body: 'x'.repeat(200) });
    const first = await seedSubscription(owner.user.id, owner.sessionId);
    const second = await seedSubscription(owner.user.id, owner.sessionId);
    const gateway = new FakePushGateway();

    const outcome = await processPushJob(
      bindings,
      { notificationId, userId: owner.user.id },
      gateway,
      NOW,
    );

    expect(outcome).toBe('done');
    expect(gateway.calls).toHaveLength(2);
    const payload = JSON.parse(gateway.calls[0]!.payload) as PushMessagePayload;
    expect(payload.v).toBe(1);
    expect(payload.id).toBe(notificationId);
    expect(payload.body).toHaveLength(120);
    expect(payload.url).toBe('/chat/01J0000000000000000000000A');
    expect(payload.tag).toMatch(/^mention:/);

    for (const subscription of [first, second]) {
      const row = await subscriptionRow(subscription.id);
      expect(row?.lastSuccessAt).toBe(NOW);
      expect(row?.failureCount).toBe(0);
      expect(row?.disabledAt).toBeNull();
    }
    expect((await notificationRow(notificationId))?.pushSentAt).toBe(NOW);
  });

  it('disables only the subscription that returns 410', async () => {
    const owner = await actor();
    const notificationId = await seedNotification(owner.user.id);
    const gone = await seedSubscription(owner.user.id, owner.sessionId);
    const alive = await seedSubscription(owner.user.id, owner.sessionId);
    const gateway = new FakePushGateway()
      .respond(gone.endpoint, { status: 410 })
      .respond(alive.endpoint, { status: 201 });

    expect(
      await processPushJob(bindings, { notificationId, userId: owner.user.id }, gateway, NOW),
    ).toBe('done');

    expect((await subscriptionRow(gone.id))?.disabledAt).toBe(NOW);
    expect((await subscriptionRow(alive.id))?.disabledAt).toBeNull();
    expect((await subscriptionRow(alive.id))?.lastSuccessAt).toBe(NOW);
    expect((await notificationRow(notificationId))?.pushSentAt).toBe(NOW);
  });

  it('retries 429 without resending to devices that already succeeded', async () => {
    const owner = await actor();
    const notificationId = await seedNotification(owner.user.id);
    const accepted = await seedSubscription(owner.user.id, owner.sessionId);
    const throttled = await seedSubscription(owner.user.id, owner.sessionId);

    const first = new FakePushGateway()
      .respond(accepted.endpoint, { status: 201 })
      .respond(throttled.endpoint, { status: 429 });
    expect(
      await processPushJob(bindings, { notificationId, userId: owner.user.id }, first, NOW),
    ).toBe('retry');
    expect(first.calls).toHaveLength(2);
    expect((await notificationRow(notificationId))?.pushSentAt).toBe(NOW);

    const second = new FakePushGateway();
    expect(
      await processPushJob(bindings, { notificationId, userId: owner.user.id }, second, NOW + 1),
    ).toBe('done');
    expect(second.calls).toHaveLength(1);
    expect(second.calls[0]!.target.endpoint).toBe(throttled.endpoint);
    expect((await subscriptionRow(throttled.id))?.lastSuccessAt).toBe(NOW + 1);
  });

  it('counts other 4xx responses per notification and disables after five', async () => {
    const owner = await actor();
    const subscription = await seedSubscription(owner.user.id, owner.sessionId);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const notificationId = await seedNotification(owner.user.id);
      const gateway = new FakePushGateway().respond(subscription.endpoint, { status: 400 });
      expect(
        await processPushJob(
          bindings,
          { notificationId, userId: owner.user.id },
          gateway,
          NOW + attempt,
        ),
      ).toBe('done');
      const row = await subscriptionRow(subscription.id);
      expect(row?.failureCount).toBe(attempt);
      expect(row?.disabledAt).toBe(attempt >= 5 ? NOW + attempt : null);
    }
  });

  it('resets failure_count after a successful delivery', async () => {
    const owner = await actor();
    const subscription = await seedSubscription(owner.user.id, owner.sessionId);

    const failed = await seedNotification(owner.user.id);
    await processPushJob(
      bindings,
      { notificationId: failed, userId: owner.user.id },
      new FakePushGateway().respond(subscription.endpoint, { status: 400 }),
      NOW,
    );
    expect((await subscriptionRow(subscription.id))?.failureCount).toBe(1);

    const sent = await seedNotification(owner.user.id);
    await processPushJob(
      bindings,
      { notificationId: sent, userId: owner.user.id },
      new FakePushGateway(),
      NOW + 1,
    );
    const row = await subscriptionRow(subscription.id);
    expect(row?.failureCount).toBe(0);
    expect(row?.lastSuccessAt).toBe(NOW + 1);
  });

  it('skips disabled subscriptions', async () => {
    const owner = await actor();
    const notificationId = await seedNotification(owner.user.id);
    await seedSubscription(owner.user.id, owner.sessionId, { disabledAt: NOW - 1 });
    const gateway = new FakePushGateway();

    expect(
      await processPushJob(bindings, { notificationId, userId: owner.user.id }, gateway, NOW),
    ).toBe('skipped');
    expect(gateway.calls).toEqual([]);
  });

  it('does not send when the notification no longer exists', async () => {
    const owner = await actor();
    await seedSubscription(owner.user.id, owner.sessionId);
    const gateway = new FakePushGateway();

    expect(
      await processPushJob(
        bindings,
        { notificationId: ids.ulid(), userId: owner.user.id },
        gateway,
        NOW,
      ),
    ).toBe('skipped');
    expect(gateway.calls).toEqual([]);
  });
});

describe('POST /push/test delivery', () => {
  it('sends a synthetic payload only to the caller’s active devices', async () => {
    const owner = await actor();
    const other = await actor();
    const first = await seedSubscription(owner.user.id, owner.sessionId);
    const second = await seedSubscription(owner.user.id, owner.sessionId);
    const notCalled = await seedSubscription(other.user.id, other.sessionId);
    const gateway = new FakePushGateway()
      .respond(first.endpoint, { status: 201 })
      .respond(second.endpoint, { status: 410 });

    const result = await sendTestPush(bindings, owner.user.id, {
      gateway,
      now: () => NOW,
    });

    expect(result).toEqual({ sent: 1 });
    expect(gateway.calls.map((call) => call.target.endpoint)).toEqual([
      first.endpoint,
      second.endpoint,
    ]);
    expect(gateway.calls.some((call) => call.target.endpoint === notCalled.endpoint)).toBe(false);
    const payload = JSON.parse(gateway.calls[0]!.payload) as PushMessagePayload;
    expect(payload).toMatchObject({ v: 1, type: 'test', url: '/' });

    expect((await subscriptionRow(first.id))?.lastSuccessAt).toBe(NOW);
    expect((await subscriptionRow(second.id))?.disabledAt).toBe(NOW);
    expect((await subscriptionRow(notCalled.id))?.lastSuccessAt).toBeNull();
  });
});

describe('push subscription retention', () => {
  it('deletes only subscriptions disabled for more than 30 days', async () => {
    const owner = await actor();
    const stale = await seedSubscription(owner.user.id, owner.sessionId, {
      disabledAt: NOW - 31 * 24 * 60 * 60 * 1000,
    });
    const recent = await seedSubscription(owner.user.id, owner.sessionId, {
      disabledAt: NOW - 29 * 24 * 60 * 60 * 1000,
    });
    const active = await seedSubscription(owner.user.id, owner.sessionId);

    expect(await pruneDisabledPushSubscriptions(bindings, NOW)).toBe(1);
    expect(await subscriptionRow(stale.id)).toBeUndefined();
    expect(await subscriptionRow(recent.id)).toBeDefined();
    expect(await subscriptionRow(active.id)).toBeDefined();
  });
});
