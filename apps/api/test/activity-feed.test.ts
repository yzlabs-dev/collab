import type { ActivityEventType, ActivityItemDto, Page } from '@collab/shared';
import { createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { activityEvents, projectMembers, tasks } from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const bindings = {
  ...env,
  Q_EVENTS: { sendBatch: async () => {} },
} as unknown as Env;
const db = createDb(bindings.DB);
const origin = 'http://localhost:8787';
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;
const ids = createIdGenerator();

interface Actor {
  id: string;
  name: string;
  cookie: string;
}

let run = 0;

async function makeActor(role: 'admin' | 'member'): Promise<Actor> {
  run += 1;
  const name = role === 'admin' ? `Admin ${run}` : `Member ${run}`;
  const user = await makeUser(db, {
    email: `activity-${role}-${Date.now()}-${run}@example.com`,
    name,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, name, cookie: `session=${token}` };
}

function call(actor: Actor | null, path: string, init: RequestInit = {}) {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        'x-requested-with': 'collab',
        ...(actor ? { cookie: actor.cookie } : {}),
        ...(init.headers ?? {}),
      },
    }),
    bindings,
    ctx,
  );
}

async function createProject(admin: Actor, memberIds: string[] = []) {
  const response = await call(admin, '/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Activity project ${Date.now()}-${++run}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; name: string };
}

async function createTask(
  actor: Actor,
  projectId: string,
  title: string,
  visibility: 'public' | 'private' = 'public',
) {
  const response = await call(actor, '/tasks', {
    method: 'POST',
    body: JSON.stringify({ projectId, title, visibility }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; title: string };
}

async function page(actor: Actor | null, path: string): Promise<Page<ActivityItemDto>> {
  const response = await call(actor, path);
  expect(response.status).toBe(200);
  return (await response.json()) as Page<ActivityItemDto>;
}

async function insertActivity(input: {
  type: ActivityEventType;
  actorId?: string | null;
  projectId?: string | null;
  entityType: string;
  entityId: string;
  audience?: 'project' | 'user' | 'admins';
  audienceUserId?: string | null;
  payload?: Record<string, unknown>;
  createdAt?: number;
}): Promise<string> {
  const id = ids.ulid();
  await db
    .insert(activityEvents)
    .values({
      id,
      type: input.type,
      actorId: input.actorId ?? null,
      projectId: input.projectId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      audience: input.audience ?? 'project',
      audienceUserId: input.audienceUserId ?? null,
      payload: JSON.stringify(input.payload ?? {}),
      createdAt: input.createdAt ?? Date.now(),
      processedAt: null,
    })
    .run();
  return id;
}

describe('activity feed API', () => {
  it('serves a project feed only to project members and admins, newest first', async () => {
    const admin = await makeActor('admin');
    const memberA = await makeActor('member');
    const memberB = await makeActor('member');
    const outsider = await makeActor('member');

    const project = await createProject(admin, [memberA.id, memberB.id]);
    const task = await createTask(memberA, project.id, 'Roadmap');

    const feed = await page(memberA, `/projects/${project.id}/activity`);
    expect(feed.items.length).toBeGreaterThanOrEqual(2);
    expect(feed.items[0]!.type).toBe('task.created');
    expect(feed.items[0]!.entity).toEqual({
      type: 'task',
      id: task.id,
      title: 'Roadmap',
      url: `/projects/${project.id}/tasks/${task.id}`,
    });
    expect(feed.items[0]!.actor).toEqual({
      id: memberA.id,
      name: memberA.name,
      avatarUrl: null,
    });
    expect(feed.items[0]!.summary).toContain("created task 'Roadmap'");
    expect(feed.items.map((entry) => entry.id)).toEqual(
      [...feed.items.map((entry) => entry.id)].toSorted().reverse(),
    );

    expect((await call(memberB, `/projects/${project.id}/activity`)).status).toBe(200);
    expect((await call(admin, `/projects/${project.id}/activity`)).status).toBe(200);
    expect((await call(outsider, `/projects/${project.id}/activity`)).status).toBe(404);
    expect((await call(null, `/projects/${project.id}/activity`)).status).toBe(401);
  });

  it('unions accessible project events, the actor user events and admin events', async () => {
    const admin = await makeActor('admin');
    const memberA = await makeActor('member');
    const memberB = await makeActor('member');

    const projectA = await createProject(admin, [memberA.id]);
    const projectB = await createProject(admin, [memberB.id]);
    const taskA = await createTask(memberA, projectA.id, 'Alpha task');
    const taskB = await createTask(memberB, projectB.id, 'Beta task');

    const messageId = ids.ulid();
    const userEventId = await insertActivity({
      type: 'message.mention',
      actorId: memberB.id,
      entityType: 'message',
      entityId: messageId,
      audience: 'user',
      audienceUserId: memberA.id,
      payload: { channelId: 'chan-1', messageId },
    });
    const adminEventId = await insertActivity({
      type: 'invite.created',
      actorId: admin.id,
      entityType: 'invite',
      entityId: ids.ulid(),
      audience: 'admins',
      payload: { email: 'secret@example.com' },
    });

    const forA = await page(memberA, '/activity?limit=100');
    const idsForA = new Set(forA.items.map((entry) => entry.id));
    expect(idsForA.has(userEventId)).toBe(true);
    expect(forA.items.some((entry) => entry.entity.id === taskA.id)).toBe(true);
    expect(forA.items.some((entry) => entry.entity.id === taskB.id)).toBe(false);
    expect(idsForA.has(adminEventId)).toBe(false);
    const mention = forA.items.find((entry) => entry.id === userEventId)!;
    expect(mention.summary).toBe(`${memberB.name} mentioned you in a message`);
    expect(mention.entity.url).toBe(`/chat/chan-1?around=${messageId}`);

    const forB = await page(memberB, '/activity?limit=100');
    const idsForB = new Set(forB.items.map((entry) => entry.id));
    expect(idsForB.has(userEventId)).toBe(false);
    expect(forB.items.some((entry) => entry.entity.id === taskB.id)).toBe(true);
    expect(forB.items.some((entry) => entry.entity.id === taskA.id)).toBe(false);
    expect(idsForB.has(adminEventId)).toBe(false);

    const forAdmin = await page(admin, '/activity?limit=100');
    const idsForAdmin = new Set(forAdmin.items.map((entry) => entry.id));
    expect(idsForAdmin.has(adminEventId)).toBe(true);
    expect(idsForAdmin.has(userEventId)).toBe(false);
    expect(forAdmin.items.some((entry) => entry.entity.id === taskB.id)).toBe(true);
  });

  it('resolves titles through policy and never leaks private or deleted items', async () => {
    const admin = await makeActor('admin');
    const author = await makeActor('member');
    const reader = await makeActor('member');

    const project = await createProject(admin, [author.id, reader.id]);
    const publicTask = await createTask(author, project.id, 'Visible task');
    const privateTask = await createTask(author, project.id, 'Private task', 'private');

    const privateEventId = await insertActivity({
      type: 'task.created',
      actorId: author.id,
      projectId: project.id,
      entityType: 'task',
      entityId: privateTask.id,
      payload: { title: 'Private task' },
    });

    const readerFeed = await page(reader, `/projects/${project.id}/activity?limit=100`);
    expect(readerFeed.items.some((entry) => entry.id === privateEventId)).toBe(false);

    const authorFeed = await page(author, `/projects/${project.id}/activity?limit=100`);
    const authorPrivate = authorFeed.items.find((entry) => entry.id === privateEventId);
    expect(authorPrivate?.entity.title).toBe('Private task');

    await db.update(tasks).set({ deletedAt: Date.now() }).where(eq(tasks.id, publicTask.id)).run();
    const afterDelete = await page(reader, `/projects/${project.id}/activity?limit=100`);
    const deleted = afterDelete.items.find((entry) => entry.entity.id === publicTask.id);
    expect(deleted?.entity.title).toBeUndefined();
    expect(deleted?.entity.url).toBeUndefined();
    expect(deleted?.summary).toContain('deleted item');
  });

  it('links every readable entity type in the feed', async () => {
    const admin = await makeActor('admin');
    const member = await makeActor('member');
    const project = await createProject(admin, [member.id]);

    const milestoneResponse = await call(member, `/projects/${project.id}/milestones`, {
      method: 'POST',
      body: JSON.stringify({ title: 'Launch' }),
    });
    expect(milestoneResponse.status).toBe(201);
    const milestone = (await milestoneResponse.json()) as { id: string };

    const noteResponse = await call(member, '/notes', {
      method: 'POST',
      body: JSON.stringify({ projectId: project.id, title: 'Spec' }),
    });
    expect(noteResponse.status).toBe(201);
    const note = (await noteResponse.json()) as { id: string };

    const startsAt = Date.now() + 3_600_000;
    const eventResponse = await call(member, '/calendar/events', {
      method: 'POST',
      body: JSON.stringify({
        projectId: project.id,
        title: 'Kickoff',
        startsAt,
        endsAt: startsAt + 3_600_000,
      }),
    });
    expect(eventResponse.status).toBe(201);
    const event = (await eventResponse.json()) as { id: string };

    const channelResponse = await call(member, '/channels', {
      method: 'POST',
      body: JSON.stringify({ kind: 'project', projectId: project.id, name: 'design' }),
    });
    expect(channelResponse.status).toBe(201);
    const channel = (await channelResponse.json()) as { id: string };

    const feed = await page(member, `/projects/${project.id}/activity?limit=100`);
    const byEntity = new Map(feed.items.map((entry) => [entry.entity.id, entry]));

    expect(byEntity.get(milestone.id)?.entity).toMatchObject({
      title: 'Launch',
      url: `/projects/${project.id}/milestones`,
    });
    expect(byEntity.get(note.id)?.entity).toMatchObject({
      title: 'Spec',
      url: `/projects/${project.id}/notes?note=${note.id}`,
    });
    expect(byEntity.get(event.id)?.entity).toMatchObject({
      title: 'Kickoff',
      url: `/projects/${project.id}/calendar?event=${event.id}`,
    });
    expect(byEntity.get(channel.id)?.entity).toMatchObject({
      title: 'design',
      url: `/projects/${project.id}/chat?channel=${channel.id}`,
    });
  });

  it('drops a removed member’s access immediately', async () => {
    const admin = await makeActor('admin');
    const member = await makeActor('member');

    const project = await createProject(admin, [member.id]);
    const task = await createTask(member, project.id, 'Before removal');
    const before = await page(member, `/projects/${project.id}/activity?limit=100`);
    const taskEvent = before.items.find((entry) => entry.entity.id === task.id);
    expect(taskEvent).toBeDefined();

    await db
      .delete(projectMembers)
      .where(and(eq(projectMembers.projectId, project.id), eq(projectMembers.userId, member.id)))
      .run();

    expect((await call(member, `/projects/${project.id}/activity`)).status).toBe(404);
    const personal = await page(member, '/activity?limit=100');
    expect(personal.items.some((entry) => entry.id === taskEvent!.id)).toBe(false);
  });

  it('keeps cursors stable while new events arrive', async () => {
    const admin = await makeActor('admin');
    const project = await createProject(admin);
    const e1 = await insertActivity({
      type: 'project.created',
      actorId: admin.id,
      projectId: project.id,
      entityType: 'project',
      entityId: project.id,
      payload: { name: project.name },
      createdAt: Date.now() - 3000,
    });
    const e2 = await insertActivity({
      type: 'project.created',
      actorId: admin.id,
      projectId: project.id,
      entityType: 'project',
      entityId: project.id,
      payload: { name: project.name },
      createdAt: Date.now() - 2000,
    });
    const e3 = await insertActivity({
      type: 'project.created',
      actorId: admin.id,
      projectId: project.id,
      entityType: 'project',
      entityId: project.id,
      payload: { name: project.name },
      createdAt: Date.now() - 1000,
    });

    const first = await page(admin, `/projects/${project.id}/activity?limit=2`);
    expect(first.items.map((entry) => entry.id)).toEqual([e3, e2]);
    expect(first.nextCursor).toBe(e2);

    const e4 = await insertActivity({
      type: 'project.created',
      actorId: admin.id,
      projectId: project.id,
      entityType: 'project',
      entityId: project.id,
      payload: { name: project.name },
    });

    const second = await page(
      admin,
      `/projects/${project.id}/activity?limit=2&cursor=${first.nextCursor}`,
    );
    const secondIds = second.items.map((entry) => entry.id);
    expect(secondIds).not.toContain(e4);
    expect(secondIds).not.toContain(e3);
    expect(secondIds).not.toContain(e2);
    expect(secondIds).toContain(e1);

    const newest = await page(admin, `/projects/${project.id}/activity?limit=1`);
    expect(newest.items[0]!.id).toBe(e4);
  });
});
