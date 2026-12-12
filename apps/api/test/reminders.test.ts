import { NotificationDto, ReminderDto, createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { app } from '../src/app';
import { dispatchDueReminders } from '../src/cron/reminders';
import { createDb } from '../src/db/client';
import { activityEvents, notifications, reminders } from '../src/db/schema';
import type { Env } from '../src/env';
import {
  processNotificationEvent,
  type NotificationActivityEvent,
} from '../src/services/notifications';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const bindings = {
  ...(env as unknown as Env),
  RATE_LIMIT_BYPASS: 'false',
  Q_EVENTS: { sendBatch: async () => {} },
} as unknown as Env;
const db = createDb(bindings.DB);
const ids = createIdGenerator();
const origin = 'http://localhost:8787';
const CSRF = { 'x-requested-with': 'collab', origin };
const ListResponse = z.object({ items: z.array(ReminderDto) });
const NotificationPage = z.object({ items: z.array(NotificationDto) });

interface TestActor {
  id: string;
  cookie: string;
}

let run = 0;

async function actor(): Promise<TestActor> {
  run += 1;
  const user = await makeUser(db, {
    email: `reminders-${Date.now()}-${run}@example.com`,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, cookie: `session=${token}` };
}

async function call(
  actorValue: TestActor,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...CSRF,
        cookie: actorValue.cookie,
        ...(init.headers ?? {}),
      },
    }),
    bindings,
    {
      waitUntil: () => {},
      passThroughOnException: () => {},
    } as unknown as ExecutionContext,
  );
}

async function createReminder(
  actorValue: TestActor,
  body: Record<string, unknown>,
): Promise<Response> {
  return call(actorValue, '/reminders', { method: 'POST', body: JSON.stringify(body) });
}

async function list(actorValue: TestActor, scope: 'pending' | 'past' | 'all') {
  const response = await call(actorValue, `/reminders?scope=${scope}`);
  expect(response.status).toBe(200);
  return ListResponse.parse(await response.json()).items;
}

describe('reminders', () => {
  it('creates, lists, cancels and acknowledges reminders', async () => {
    const owner = await actor();
    const other = await actor();
    const remindAt = Date.now() + 60 * 60 * 1000;

    const created = await createReminder(owner, { text: 'Check the deploy', remindAt });
    expect(created.status).toBe(201);
    const reminder = ReminderDto.parse(await created.json());
    expect(reminder.status).toBe('pending');

    expect((await list(owner, 'pending')).map((item) => item.id)).toContain(reminder.id);
    expect(await list(other, 'pending')).toHaveLength(0);

    // Ownership is hidden as not-found.
    expect((await call(other, `/reminders/${reminder.id}`, { method: 'DELETE' })).status).toBe(404);

    expect((await call(owner, `/reminders/${reminder.id}`, { method: 'DELETE' })).status).toBe(204);
    const past = await list(owner, 'past');
    expect(past.find((item) => item.id === reminder.id)?.status).toBe('cancelled');
    expect((await call(owner, `/reminders/${reminder.id}`, { method: 'DELETE' })).status).toBe(409);
  });

  it('rejects past, too-distant and empty reminders', async () => {
    const owner = await actor();
    expect(
      (await createReminder(owner, { text: 'Past', remindAt: Date.now() - 1000 })).status,
    ).toBe(422);
    expect(
      (
        await createReminder(owner, {
          text: 'Too far',
          remindAt: Date.now() + 366 * 24 * 60 * 60 * 1000,
        })
      ).status,
    ).toBe(422);
    expect(
      (await createReminder(owner, { text: '   ', remindAt: Date.now() + 60_000 })).status,
    ).toBe(422);
  });

  it('dispatches once across two cron runs and creates the due notification', async () => {
    const owner = await actor();
    const now = Date.UTC(2026, 11, 13, 12, 0, 0);
    const reminderId = ids.ulid();
    await db.insert(reminders).values({
      id: reminderId,
      userId: owner.id,
      text: 'Water the plants',
      remindAt: now - 1_000,
      status: 'pending',
      sourceChannelId: null,
      sourceMessageId: null,
      createdAt: now - 60_000,
      sentAt: null,
      acknowledgedAt: null,
    });

    expect(await dispatchDueReminders(bindings, now)).toBe(1);
    expect(await dispatchDueReminders(bindings, now)).toBe(0);

    const stored = await db.select().from(reminders).where(eq(reminders.id, reminderId)).get();
    expect(stored?.status).toBe('sent');
    expect(stored?.sentAt).toBe(now);

    const activity = await db
      .select()
      .from(activityEvents)
      .where(and(eq(activityEvents.type, 'reminder.due'), eq(activityEvents.entityId, reminderId)))
      .get();
    expect(activity).toBeTruthy();
    expect(activity?.audienceUserId).toBe(owner.id);

    // The consumer runs while the user is offline; the notification is stored
    // and appears on their next request.
    const event: NotificationActivityEvent = {
      id: activity!.id,
      type: activity!.type,
      actorId: activity!.actorId,
      projectId: activity!.projectId,
      entityType: activity!.entityType,
      entityId: activity!.entityId,
      audience: 'user',
      audienceUserId: activity!.audienceUserId,
      payload: {},
      createdAt: activity!.createdAt,
    };
    await processNotificationEvent(bindings, event, {
      notify: async () => {},
      push: async () => {},
    });

    const page = await call(owner, '/notifications');
    expect(page.status).toBe(200);
    const notification = NotificationPage.parse(await page.json()).items.find(
      (item) => item.type === 'reminder.due' && item.entityId === reminderId,
    );
    expect(notification).toBeTruthy();
    expect(notification?.critical).toBe(true);

    const notificationAck = await call(owner, `/notifications/${notification!.id}/ack`, {
      method: 'POST',
    });
    expect(notificationAck.status).toBe(200);
    const acknowledged = await db
      .select()
      .from(reminders)
      .where(eq(reminders.id, reminderId))
      .get();
    expect(acknowledged?.status).toBe('acknowledged');
    expect(acknowledged?.acknowledgedAt).not.toBeNull();

    const cleared = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notification!.id))
      .get();
    expect(cleared?.acknowledgedAt).not.toBeNull();
    expect(cleared?.readAt).not.toBeNull();

    // The reminder endpoint is also idempotent and clears escalation.
    const reminderAck = await call(owner, `/reminders/${reminderId}/ack`, { method: 'POST' });
    expect(reminderAck.status).toBe(200);
    expect(ReminderDto.parse(await reminderAck.json()).status).toBe('acknowledged');
  });
});
