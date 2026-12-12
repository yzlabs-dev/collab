import { NotificationDto, createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { createDb } from '../../src/db/client';
import { notifications, projects, projectMembers } from '../../src/db/schema';
import type { Env } from '../../src/env';
import { createSession } from '../../src/services/sessions';
import { makeUser } from '../factories/users';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const origin = 'http://localhost:8787';
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;
const ids = createIdGenerator();
const NOW = Date.now();

let run = 0;

interface Actor {
  id: string;
  cookie: string;
}

async function actor(role: 'admin' | 'member' = 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `perm-notification-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, cookie: `session=${token}` };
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

async function seedNotification(userId: string, title: string) {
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
    title,
    body: '',
    url: '/chat/x',
    dedupeKey: null,
    createdAt: NOW,
    readAt: null,
    acknowledgedAt: null,
  });
  return id;
}

async function seedProject(createdBy: string): Promise<string> {
  const id = ids.ulid();
  await db.insert(projects).values({
    id,
    name: `Permission project ${id}`,
    description: '',
    createdBy,
    createdAt: NOW,
    updatedAt: NOW,
  });
  return id;
}

describe('notification permission matrix', () => {
  it('requires a session for every endpoint', async () => {
    const other = await actor();
    const id = await seedNotification(other.id, 'Private');

    expect((await call(null, '/notifications')).status).toBe(401);
    expect((await call(null, '/notifications/unread-count')).status).toBe(401);
    expect((await call(null, `/notifications/${id}/read`, { method: 'POST' })).status).toBe(401);
    expect((await call(null, '/notifications/read-all', { method: 'POST' })).status).toBe(401);
    expect((await call(null, `/notifications/${id}/ack`, { method: 'POST' })).status).toBe(401);
    expect((await call(null, '/notification-preferences')).status).toBe(401);
    expect(
      (await call(null, '/notification-preferences', { method: 'PUT', body: '{"items":[]}' }))
        .status,
    ).toBe(401);
    expect((await call(null, `/projects/${ids.ulid()}/mute`, { method: 'PUT' })).status).toBe(401);
  });

  it('only ever exposes the actor’s own notifications', async () => {
    const owner = await actor();
    const other = await actor();
    const ownerId = await seedNotification(owner.id, 'Mine');
    const otherId = await seedNotification(other.id, 'Theirs');

    const list = (await (await call(owner, '/notifications')).json()) as {
      items: NotificationDto[];
    };
    expect(list.items.map((item) => item.id)).toEqual([ownerId]);

    const count = (await (await call(owner, '/notifications/unread-count')).json()) as {
      count: number;
    };
    expect(count).toEqual({ count: 1 });

    // Reading or acknowledging someone else's notification is a 404, not a 403.
    expect((await call(owner, `/notifications/${otherId}/read`, { method: 'POST' })).status).toBe(
      404,
    );
    expect((await call(owner, `/notifications/${otherId}/ack`, { method: 'POST' })).status).toBe(
      404,
    );
    const untouched = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, otherId))
      .get();
    expect(untouched?.readAt).toBeNull();
    expect(untouched?.acknowledgedAt).toBeNull();

    // read-all only touches the actor's rows.
    expect((await call(owner, '/notifications/read-all', { method: 'POST' })).status).toBe(204);
    const otherRow = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, otherId))
      .get();
    expect(otherRow?.readAt).toBeNull();
  });

  it('writes preferences per user only', async () => {
    const owner = await actor();
    const other = await actor();
    expect(
      (
        await call(owner, '/notification-preferences', {
          method: 'PUT',
          body: JSON.stringify({
            items: [{ type: 'dm', inApp: false, push: false, email: false }],
          }),
        })
      ).status,
    ).toBe(200);

    const otherPrefs = (await (await call(other, '/notification-preferences')).json()) as {
      items: { type: string; inApp: boolean }[];
    };
    expect(otherPrefs.items.find((item) => item.type === 'dm')?.inApp).toBe(true);
  });

  it('requires project access to mute and allows admins everywhere', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const outsider = await actor();
    const projectId = await seedProject(admin.id);
    await db.insert(projectMembers).values({
      projectId,
      userId: member.id,
      addedBy: admin.id,
      addedAt: NOW,
    });

    expect((await call(outsider, `/projects/${projectId}/mute`, { method: 'PUT' })).status).toBe(
      404,
    );
    expect((await call(outsider, `/projects/${projectId}/mute`, { method: 'DELETE' })).status).toBe(
      404,
    );
    expect((await call(member, `/projects/${projectId}/mute`, { method: 'PUT' })).status).toBe(204);
    expect((await call(admin, `/projects/${projectId}/mute`, { method: 'PUT' })).status).toBe(204);

    expect((await call(outsider, `/projects/${ids.ulid()}/mute`, { method: 'PUT' })).status).toBe(
      404,
    );
  });
});
