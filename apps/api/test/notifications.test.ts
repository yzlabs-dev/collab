import { NOTIFICATION_TYPES, NotificationDto, createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { purgeExpiredNotifications } from '../src/cron/notifications-retention';
import { createDb } from '../src/db/client';
import {
  activityEvents,
  channelMembers,
  channels,
  messages,
  notifications,
  projects,
  projectMembers,
  tasks,
  type UserRow,
} from '../src/db/schema';
import type { Env } from '../src/env';
import { processActivityEvent } from '../src/queues/events';
import { onChannelRead } from '../src/services/notifications/onChannelRead';
import { processNotificationEvent } from '../src/services/notifications/pipeline';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';
import { connectWebSocket, type TestWebSocketClient, WS_TEST_ORIGIN } from './helpers/ws';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const origin = 'http://localhost:8787';
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;
const ids = createIdGenerator();
const NOW = Date.now();
const clients: TestWebSocketClient[] = [];

afterEach(() => {
  for (const client of clients.splice(0)) {
    try {
      client.close();
    } catch {
      // Already closed.
    }
  }
});

let run = 0;

interface Actor {
  user: UserRow;
  cookie: string;
}

async function actor(role: 'admin' | 'member' = 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `notifications-${role}-${Date.now()}-${run}@example.com`,
    role,
    name: `Notifications ${run}`,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { user, cookie: `session=${token}` };
}

async function call(user: Actor | null, path: string, init: RequestInit = {}) {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        'x-requested-with': 'collab',
        ...(user ? { cookie: user.cookie } : {}),
        ...(init.headers ?? {}),
      },
    }),
    bindings,
    ctx,
  );
}

async function seedNotification(
  userId: string,
  overrides: Partial<typeof notifications.$inferInsert> = {},
) {
  const id = ids.ulid();
  await db.insert(notifications).values({
    id,
    userId,
    type: 'dm',
    critical: false,
    projectId: null,
    entityType: 'message',
    entityId: ids.ulid(),
    actorId: null,
    title: 'Hello',
    body: 'Body',
    url: '/chat/x',
    dedupeKey: null,
    createdAt: NOW,
    readAt: null,
    acknowledgedAt: null,
    ...overrides,
  });
  return id;
}

async function seedProject(createdBy: string): Promise<string> {
  const id = ids.ulid();
  await db.insert(projects).values({
    id,
    name: `Project ${id}`,
    description: '',
    createdBy,
    createdAt: NOW,
    updatedAt: NOW,
  });
  return id;
}

async function seedTask(projectId: string, createdBy: string, assigneeId: string) {
  const id = ids.ulid();
  await db.insert(tasks).values({
    id,
    projectId,
    title: 'Notified task',
    description: '',
    status: 'todo',
    priority: 'medium',
    assigneeId,
    dueDate: null,
    position: ids.ulid(),
    visibility: 'public',
    createdBy,
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
  });
  return id;
}

describe('GET /notifications', () => {
  it('lists only the actor’s notifications, newest first, with unread filtering', async () => {
    const owner = await actor();
    const other = await actor();
    const older = await seedNotification(owner.user.id, { title: 'Older', createdAt: NOW - 1 });
    const newer = await seedNotification(owner.user.id, {
      title: 'Newer',
      createdAt: NOW,
      readAt: NOW,
    });
    await seedNotification(other.user.id, { title: 'Other user' });

    const all = await call(owner, '/notifications');
    expect(all.status).toBe(200);
    const page = (await all.json()) as { items: NotificationDto[]; nextCursor: string | null };
    expect(page.items.map((item) => item.id)).toEqual([newer, older]);
    expect(NotificationDto.parse(page.items[0])).toBeTruthy();

    const unread = await call(owner, '/notifications?unread=true');
    const unreadPage = (await unread.json()) as { items: NotificationDto[] };
    expect(unreadPage.items.map((item) => item.id)).toEqual([older]);
  });

  it('paginates with a cursor', async () => {
    const owner = await actor();
    const first = await seedNotification(owner.user.id);
    const second = await seedNotification(owner.user.id);
    const page = (await (await call(owner, '/notifications?limit=1')).json()) as {
      items: NotificationDto[];
      nextCursor: string | null;
    };
    expect(page.items.map((item) => item.id)).toEqual([second]);
    expect(page.nextCursor).toBe(second);

    const next = (await (
      await call(owner, `/notifications?limit=1&cursor=${page.nextCursor}`)
    ).json()) as { items: NotificationDto[] };
    expect(next.items.map((item) => item.id)).toEqual([first]);
  });

  it('counts unread notifications but excludes muted non-exempt projects', async () => {
    const owner = await actor();
    const projectId = await seedProject(owner.user.id);
    await db.insert(projectMembers).values({
      projectId,
      userId: owner.user.id,
      addedBy: owner.user.id,
      addedAt: NOW,
    });
    await seedNotification(owner.user.id, { type: 'task.assigned', projectId });
    await seedNotification(owner.user.id, { type: 'mention', projectId, critical: true });
    await seedNotification(owner.user.id, { type: 'dm', readAt: NOW });

    const response = await call(owner, '/notifications/unread-count');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ count: 2 });

    expect(
      (
        await call(owner, `/projects/${projectId}/mute`, {
          method: 'PUT',
        })
      ).status,
    ).toBe(204);

    const muted = await call(owner, '/notifications/unread-count');
    expect(await muted.json()).toEqual({ count: 1 });
  });

  it('requires authentication', async () => {
    expect((await call(null, '/notifications')).status).toBe(401);
  });
});

describe('notification read and ack endpoints', () => {
  it('marks one notification read and emits notification.updated', async () => {
    const owner = await actor();
    const id = await seedNotification(owner.user.id);
    const client = await connectWebSocket({ cookie: owner.cookie });
    clients.push(client);
    await client.waitFor('ready');

    const response = await call(owner, `/notifications/${id}/read`, { method: 'POST' });
    expect(response.status).toBe(204);
    const frame = await client.waitFor('notification.updated');
    expect(frame.notificationId).toBe(id);
    expect(frame.readAt).toEqual(expect.any(Number));

    const row = await db.select().from(notifications).where(eq(notifications.id, id)).get();
    expect(row?.readAt).not.toBeNull();
  });

  it('marks every unread notification read', async () => {
    const owner = await actor();
    const first = await seedNotification(owner.user.id);
    const second = await seedNotification(owner.user.id);
    expect((await call(owner, '/notifications/read-all', { method: 'POST' })).status).toBe(204);

    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, owner.user.id));
    expect(rows.map((row) => row.id).sort()).toEqual([first, second].sort());
    expect(rows.every((row) => row.readAt !== null)).toBe(true);
  });

  it('acknowledges a notification and sets both timestamps', async () => {
    const owner = await actor();
    const id = await seedNotification(owner.user.id);
    const response = await call(owner, `/notifications/${id}/ack`, { method: 'POST' });
    expect(response.status).toBe(200);
    const dto = NotificationDto.parse(await response.json());
    expect(dto.id).toBe(id);
    expect(dto.readAt).not.toBeNull();
    expect(dto.acknowledgedAt).not.toBeNull();

    const [row] = await db.select().from(notifications).where(eq(notifications.id, id));
    expect(row?.readAt).not.toBeNull();
    expect(row?.acknowledgedAt).not.toBeNull();
  });
});

describe('notification preferences', () => {
  it('returns every type with defaults filled in', async () => {
    const owner = await actor();
    const response = await call(owner, '/notification-preferences');
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { type: string; inApp: boolean; push: boolean; email: boolean; critical: boolean }[];
      mutedProjectIds: string[];
    };
    expect(body.items.map((item) => item.type)).toEqual([...NOTIFICATION_TYPES]);
    expect(body.items.find((item) => item.type === 'mention')).toEqual({
      type: 'mention',
      inApp: true,
      push: true,
      email: true,
      critical: true,
    });
    expect(body.items.find((item) => item.type === 'task.commented')?.push).toBe(false);
    expect(body.mutedProjectIds).toEqual([]);
  });

  it('updates supplied types and leaves the rest at defaults', async () => {
    const owner = await actor();
    const response = await call(owner, '/notification-preferences', {
      method: 'PUT',
      body: JSON.stringify({
        items: [{ type: 'dm', inApp: false, push: false, email: false }],
      }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { type: string; inApp: boolean; push: boolean; email: boolean }[];
    };
    expect(body.items.find((item) => item.type === 'dm')).toMatchObject({
      inApp: false,
      push: false,
      email: false,
    });
    expect(body.items.find((item) => item.type === 'mention')?.inApp).toBe(true);
  });

  it('rejects unknown notification types with 422', async () => {
    const owner = await actor();
    const response = await call(owner, '/notification-preferences', {
      method: 'PUT',
      body: JSON.stringify({
        items: [{ type: 'not-a-type', inApp: true, push: true, email: true }],
      }),
    });
    expect(response.status).toBe(422);
  });
});

describe('project mute endpoints', () => {
  it('requires project access and toggles idempotently', async () => {
    const owner = await actor();
    const outsider = await actor();
    const projectId = await seedProject(owner.user.id);
    await db.insert(projectMembers).values({
      projectId,
      userId: owner.user.id,
      addedBy: owner.user.id,
      addedAt: NOW,
    });

    expect((await call(outsider, `/projects/${projectId}/mute`, { method: 'PUT' })).status).toBe(
      404,
    );
    expect((await call(owner, `/projects/${projectId}/mute`, { method: 'PUT' })).status).toBe(204);
    expect((await call(owner, `/projects/${projectId}/mute`, { method: 'PUT' })).status).toBe(204);

    const prefs = (await (await call(owner, '/notification-preferences')).json()) as {
      mutedProjectIds: string[];
    };
    expect(prefs.mutedProjectIds).toEqual([projectId]);

    expect((await call(owner, `/projects/${projectId}/mute`, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await call(owner, `/projects/${projectId}/mute`, { method: 'DELETE' })).status).toBe(
      204,
    );
    const after = (await (await call(owner, '/notification-preferences')).json()) as {
      mutedProjectIds: string[];
    };
    expect(after.mutedProjectIds).toEqual([]);
  });
});

describe('pipeline integration', () => {
  it('delivers notification.created to a live socket through UserDO', async () => {
    const author = await actor();
    const assignee = await actor();
    const projectId = await seedProject(author.user.id);
    await db.insert(projectMembers).values([
      { projectId, userId: author.user.id, addedBy: author.user.id, addedAt: NOW },
      { projectId, userId: assignee.user.id, addedBy: author.user.id, addedAt: NOW },
    ]);
    const taskId = await seedTask(projectId, author.user.id, assignee.user.id);
    const client = await connectWebSocket({ cookie: assignee.cookie });
    clients.push(client);
    await client.waitFor('ready');

    const result = await processNotificationEvent(
      bindings,
      {
        id: ids.ulid(),
        type: 'task.assigned',
        actorId: author.user.id,
        projectId,
        entityType: 'task',
        entityId: taskId,
        audience: 'project',
        audienceUserId: null,
        payload: { assigneeId: assignee.user.id },
        createdAt: NOW,
      },
      { escalationDelayMinutes: 10 },
    );
    expect(result.created).toHaveLength(1);

    const frame = await client.waitFor('notification.created');
    expect(frame.notification.id).toBe(result.created[0]?.id);
    expect(frame.notification.type).toBe('task.assigned');
  });

  it('is wired into the events queue handler', async () => {
    const author = await actor();
    const assignee = await actor();
    const projectId = await seedProject(author.user.id);
    await db.insert(projectMembers).values([
      { projectId, userId: author.user.id, addedBy: author.user.id, addedAt: NOW },
      { projectId, userId: assignee.user.id, addedBy: author.user.id, addedAt: NOW },
    ]);
    const taskId = await seedTask(projectId, author.user.id, assignee.user.id);
    const activityId = ids.ulid();
    await db.insert(activityEvents).values({
      id: activityId,
      type: 'task.assigned',
      actorId: author.user.id,
      projectId,
      entityType: 'task',
      entityId: taskId,
      audience: 'project',
      audienceUserId: null,
      payload: JSON.stringify({ assigneeId: assignee.user.id }),
      createdAt: NOW,
    });

    expect(await processActivityEvent(bindings, activityId)).toBe(true);
    const rows = await db
      .select()
      .from(notifications)
      .where(
        and(eq(notifications.userId, assignee.user.id), eq(notifications.type, 'task.assigned')),
      );
    expect(rows).toHaveLength(1);
    const processed = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.id, activityId))
      .get();
    expect(processed?.processedAt).not.toBeNull();
  });
});

describe('onChannelRead', () => {
  it('marks mentions and DMs at or before the read pointer, leaving later messages unread', async () => {
    const owner = await actor();
    const channelAuthor = await actor();
    const channelId = ids.ulid();
    await db.insert(channels).values({
      id: channelId,
      kind: 'dm',
      dmKey: `dm-${channelId}`,
      createdBy: channelAuthor.user.id,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await db.insert(channelMembers).values([
      { channelId, userId: owner.user.id, joinedAt: NOW },
      { channelId, userId: channelAuthor.user.id, joinedAt: NOW },
    ]);
    const first = ids.ulid();
    const second = ids.ulid();
    await db.insert(messages).values([
      {
        id: first,
        channelId,
        authorId: channelAuthor.user.id,
        kind: 'user',
        body: 'First',
        createdAt: NOW,
      },
      {
        id: second,
        channelId,
        authorId: channelAuthor.user.id,
        kind: 'user',
        body: 'Second',
        createdAt: NOW + 1,
      },
    ]);

    const earlierMention = await seedNotification(owner.user.id, {
      type: 'mention',
      entityType: 'message',
      entityId: first,
      readAt: null,
    });
    const laterDm = await seedNotification(owner.user.id, {
      type: 'dm',
      entityType: 'message',
      entityId: second,
      readAt: null,
    });
    const otherType = await seedNotification(owner.user.id, {
      type: 'task.assigned',
      entityType: 'task',
      entityId: ids.ulid(),
      readAt: null,
    });

    const changed = await onChannelRead(bindings, owner.user.id, channelId, first);
    expect(changed).toEqual([earlierMention]);

    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, owner.user.id));
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get(earlierMention)?.readAt).not.toBeNull();
    expect(byId.get(laterDm)?.readAt).toBeNull();
    expect(byId.get(otherType)?.readAt).toBeNull();

    const afterSecond = await onChannelRead(bindings, owner.user.id, channelId, second);
    expect(afterSecond).toEqual([laterDm]);
  });
});

describe('notification retention', () => {
  it('deletes notifications older than 180 days', async () => {
    const owner = await actor();
    const oldId = await seedNotification(owner.user.id, { createdAt: NOW - 181 * 86_400_000 });
    const freshId = await seedNotification(owner.user.id, { createdAt: NOW });

    const deleted = await purgeExpiredNotifications(bindings, NOW);
    expect(deleted).toBeGreaterThanOrEqual(1);
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, owner.user.id));
    expect(rows.map((row) => row.id)).toEqual([freshId]);
    expect(rows.some((row) => row.id === oldId)).toBe(false);
  });
});

describe('shared defaults', () => {
  it('keeps the type list stable', () => {
    expect(NOTIFICATION_TYPES).toContain('mention');
    expect(WS_TEST_ORIGIN).toBe(origin);
  });
});
