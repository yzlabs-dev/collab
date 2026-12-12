import { createIdGenerator, type ActivityItemDto, type Page } from '@collab/shared';
import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { createDb } from '../../src/db/client';
import { activityEvents, projectMembers } from '../../src/db/schema';
import type { Env } from '../../src/env';
import { createSession } from '../../src/services/sessions';
import { makeUser } from '../factories/users';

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
  cookie: string;
}

let run = 0;

async function makeActor(role: 'admin' | 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `activity-permission-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, cookie: `session=${token}` };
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

async function createProject(admin: Actor, memberIds: string[]) {
  const response = await call(admin, '/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Permission activity ${Date.now()}-${++run}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

async function personal(actor: Actor): Promise<Page<ActivityItemDto>> {
  const response = await call(actor, '/activity?limit=100');
  expect(response.status).toBe(200);
  return (await response.json()) as Page<ActivityItemDto>;
}

async function insertPrivateEvent(
  projectId: string,
  actorId: string,
  entityId: string,
): Promise<string> {
  const id = ids.ulid();
  await db
    .insert(activityEvents)
    .values({
      id,
      type: 'task.created',
      actorId,
      projectId,
      entityType: 'task',
      entityId,
      audience: 'project',
      audienceUserId: null,
      payload: JSON.stringify({ title: 'Private title' }),
      createdAt: Date.now(),
      processedAt: null,
    })
    .run();
  return id;
}

describe('activity feed permission matrix', () => {
  it('scopes project feeds, personal feeds and admin events to the viewer', async () => {
    const admin = await makeActor('admin');
    const memberA = await makeActor('member');
    const memberB = await makeActor('member');

    const projectA = await createProject(admin, [memberA.id]);
    const projectB = await createProject(admin, [memberB.id]);
    const adminEventId = ids.ulid();
    await db
      .insert(activityEvents)
      .values({
        id: adminEventId,
        type: 'invite.revoked',
        actorId: admin.id,
        projectId: null,
        entityType: 'invite',
        entityId: ids.ulid(),
        audience: 'admins',
        audienceUserId: null,
        payload: JSON.stringify({ email: 'a@example.com' }),
        createdAt: Date.now(),
        processedAt: null,
      })
      .run();

    expect((await call(memberA, `/projects/${projectA.id}/activity`)).status).toBe(200);
    expect((await call(memberA, `/projects/${projectB.id}/activity`)).status).toBe(404);
    expect((await call(null, `/projects/${projectA.id}/activity`)).status).toBe(401);

    const a = await personal(memberA);
    expect(a.items.some((item) => item.entity.type === 'project')).toBe(true);
    expect(a.items.some((item) => item.id === adminEventId)).toBe(false);

    const adminFeed = await personal(admin);
    expect(adminFeed.items.some((item) => item.id === adminEventId)).toBe(true);
  });

  it('drops private entities and revoked membership immediately', async () => {
    const admin = await makeActor('admin');
    const author = await makeActor('member');
    const reader = await makeActor('member');
    const project = await createProject(admin, [author.id, reader.id]);

    const privateEventId = await insertPrivateEvent(project.id, author.id, ids.ulid());
    const readerFeed = await personal(reader);
    expect(readerFeed.items.some((item) => item.id === privateEventId)).toBe(false);

    await db
      .delete(projectMembers)
      .where(and(eq(projectMembers.projectId, project.id), eq(projectMembers.userId, reader.id)))
      .run();

    expect((await call(reader, `/projects/${project.id}/activity`)).status).toBe(404);
    expect(
      (await personal(reader)).items.some(
        (item) => item.entity.type === 'project' && item.entity.id === project.id,
      ),
    ).toBe(false);
  });
});
