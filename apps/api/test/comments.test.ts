import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { activityEvents } from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const db = createDb((env as unknown as Env).DB);
const origin = 'http://localhost:8787';
const bindings = env as unknown as Env;
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

let run = 0;

async function actor(role: 'admin' | 'member' = 'member') {
  run += 1;
  const user = await makeUser(db, {
    email: `comment-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { user, cookie: `session=${token}` };
}

async function call(cookie: string, path: string, init: RequestInit = {}) {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        cookie,
        'x-requested-with': 'collab',
        ...(init.headers ?? {}),
      },
    }),
    bindings,
    ctx,
  );
}

async function setup() {
  const admin = await actor('admin');
  const memberA = await actor();
  const memberA2 = await actor();
  const outsider = await actor();
  const projectResponse = await call(admin.cookie, '/projects', {
    method: 'POST',
    body: JSON.stringify({
      name: `Comments ${Date.now()} ${Math.random()}`,
      memberIds: [memberA.user.id, memberA2.user.id],
    }),
  });
  expect(projectResponse.status).toBe(201);
  const project = (await projectResponse.json()) as { id: string };
  const taskResponse = await call(memberA.cookie, '/tasks', {
    method: 'POST',
    body: JSON.stringify({ projectId: project.id, title: 'Discuss me' }),
  });
  expect(taskResponse.status).toBe(201);
  const task = (await taskResponse.json()) as { id: string };
  return { admin, memberA, memberA2, outsider, project, task };
}

async function addComment(cookie: string, taskId: string, body: string) {
  return call(cookie, `/tasks/${taskId}/comments`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
}

describe('task comments', () => {
  it('creates, lists, edits and deletes comments with counts and activity', async () => {
    const { admin, memberA, memberA2, project, task } = await setup();

    const created = await addComment(memberA.cookie, task.id, `First <@user:${memberA2.user.id}>`);
    expect(created.status).toBe(201);
    const comment = (await created.json()) as { id: string; body: string; author: { id: string } };
    expect(comment.body).toContain('<@user:');
    expect(comment.author.id).toBe(memberA.user.id);

    const second = await addComment(memberA2.cookie, task.id, 'Second');
    expect(second.status).toBe(201);

    const list = (await (
      await call(memberA.cookie, `/tasks/${task.id}/comments?limit=1`)
    ).json()) as { items: { id: string }[]; nextCursor: string | null };
    expect(list.items).toHaveLength(1);
    expect(list.nextCursor).toBeTypeOf('string');
    const next = (await (
      await call(memberA.cookie, `/tasks/${task.id}/comments?limit=1&cursor=${list.nextCursor}`)
    ).json()) as { items: { id: string }[] };
    expect(next.items).toHaveLength(1);
    expect(next.items[0]?.id).not.toBe(list.items[0]?.id);

    const detail = (await (await call(memberA.cookie, `/tasks/${task.id}`)).json()) as {
      commentsCount: number;
    };
    expect(detail.commentsCount).toBe(2);

    const forbiddenEdit = await call(memberA2.cookie, `/task-comments/${comment.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ body: 'hijack' }),
    });
    expect(forbiddenEdit.status).toBe(403);

    const edit = await call(memberA.cookie, `/task-comments/${comment.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ body: 'Edited body' }),
    });
    expect(edit.status).toBe(200);
    const edited = (await edit.json()) as { editedAt: number | null; body: string };
    expect(edited.body).toBe('Edited body');
    expect(edited.editedAt).toBeTypeOf('number');

    expect(
      (await call(memberA2.cookie, `/task-comments/${comment.id}`, { method: 'DELETE' })).status,
    ).toBe(403);
    expect(
      (await call(admin.cookie, `/task-comments/${comment.id}`, { method: 'DELETE' })).status,
    ).toBe(204);

    const remaining = (await (await call(memberA.cookie, `/tasks/${task.id}/comments`)).json()) as {
      items: { id: string }[];
    };
    expect(remaining.items.map((item) => item.id)).not.toContain(comment.id);

    const events = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.entityId, comment.id));
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('task.commented');
    const payload = JSON.parse(events[0]?.payload ?? '{}') as { mentions?: string[] };
    expect(payload.mentions).toEqual([memberA2.user.id]);

    // Mentioning a non-member is rejected.
    const stranger = await actor();
    expect(
      (await addComment(memberA.cookie, task.id, `<@user:${stranger.user.id}> hello`)).status,
    ).toBe(422);
    expect((await addComment(memberA.cookie, task.id, '<@all> hello')).status).toBe(422);

    // Public item of the same project is allowed; private items are not.
    expect((await addComment(memberA.cookie, task.id, `<@task:${task.id}>`)).status).toBe(201);
    const privateTask = (await (
      await call(memberA.cookie, '/tasks', {
        method: 'POST',
        body: JSON.stringify({ projectId: project.id, title: 'Secret', visibility: 'private' }),
      })
    ).json()) as { id: string };
    expect((await addComment(memberA.cookie, task.id, `<@task:${privateTask.id}>`)).status).toBe(
      422,
    );

    // Malformed tokens are ignored rather than rejected.
    expect((await addComment(memberA.cookie, task.id, 'literal <@user:nope>')).status).toBe(201);
  });

  it('returns 404 for users without task access and rejects private-task comments', async () => {
    const { memberA, outsider, project, task } = await setup();
    const comment = (await (await addComment(memberA.cookie, task.id, 'Visible')).json()) as {
      id: string;
    };

    expect((await call(outsider.cookie, `/tasks/${task.id}/comments`)).status).toBe(404);
    expect((await addComment(outsider.cookie, task.id, 'Nope')).status).toBe(404);
    expect(
      (await call(outsider.cookie, `/task-comments/${comment.id}`, { method: 'DELETE' })).status,
    ).toBe(404);

    const privateTask = (await (
      await call(memberA.cookie, '/tasks', {
        method: 'POST',
        body: JSON.stringify({ projectId: project.id, title: 'Private', visibility: 'private' }),
      })
    ).json()) as { id: string };
    expect((await addComment(memberA.cookie, privateTask.id, 'Not allowed')).status).toBe(422);
    expect((await addComment(outsider.cookie, privateTask.id, 'Not allowed')).status).toBe(404);
  });
});
