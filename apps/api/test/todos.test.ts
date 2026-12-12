import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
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
    email: `todo-${role}-${Date.now()}-${run}@example.com`,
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
  const memberB = await actor();
  const projectResponse = await call(admin.cookie, '/projects', {
    method: 'POST',
    body: JSON.stringify({
      name: `Todos ${Date.now()} ${Math.random()}`,
      memberIds: [memberA.user.id, memberB.user.id],
    }),
  });
  expect(projectResponse.status).toBe(201);
  const project = (await projectResponse.json()) as { id: string };
  const taskResponse = await call(memberA.cookie, '/tasks', {
    method: 'POST',
    body: JSON.stringify({ projectId: project.id, title: 'Shared task' }),
  });
  expect(taskResponse.status).toBe(201);
  const task = (await taskResponse.json()) as { id: string };
  return { admin, memberA, memberB, project, task };
}

async function createTodo(cookie: string, body: Record<string, unknown>) {
  return call(cookie, '/todos', { method: 'POST', body: JSON.stringify(body) });
}

async function listTodos(cookie: string, query = '') {
  const response = await call(cookie, `/todos${query}`);
  expect(response.status).toBe(200);
  return (await response.json()) as {
    items: {
      id: string;
      text: string;
      task: { id: string; title: string } | null;
      done: boolean;
    }[];
  };
}

describe('todos', () => {
  it('keeps todos private per owner even on a shared task', async () => {
    const { memberA, memberB, task } = await setup();
    const created = await createTodo(memberA.cookie, { text: 'A only', taskId: task.id });
    expect(created.status).toBe(201);
    const todo = (await created.json()) as { id: string; task: { id: string; title: string } };
    expect(todo.task).toEqual({ id: task.id, title: 'Shared task' });

    expect((await listTodos(memberB.cookie)).items).toHaveLength(0);
    const forbidden = await call(memberB.cookie, `/todos/${todo.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ text: 'hijack' }),
    });
    expect(forbidden.status).toBe(404);
    expect((await call(memberB.cookie, `/todos/${todo.id}`, { method: 'DELETE' })).status).toBe(
      404,
    );

    const own = await listTodos(memberA.cookie);
    expect(own.items.map((item) => item.id)).toEqual([todo.id]);
  });

  it('rejects attaching to an unreadable task and creates nothing', async () => {
    const { memberA, memberB, project, task } = await setup();
    const outsider = await actor();

    const rejected = await createTodo(outsider.cookie, { text: 'Sneaky', taskId: task.id });
    expect(rejected.status).toBe(404);
    expect((await listTodos(outsider.cookie)).items).toHaveLength(0);

    const privateTask = (await (
      await call(memberA.cookie, '/tasks', {
        method: 'POST',
        body: JSON.stringify({ projectId: project.id, title: 'Private', visibility: 'private' }),
      })
    ).json()) as { id: string };

    const privateRejected = await createTodo(memberB.cookie, {
      text: 'Not mine to read',
      taskId: privateTask.id,
    });
    expect(privateRejected.status).toBe(404);
    expect((await listTodos(memberB.cookie)).items).toHaveLength(0);

    const ownPrivate = await createTodo(memberA.cookie, {
      text: 'Mine',
      taskId: privateTask.id,
    });
    expect(ownPrivate.status).toBe(201);
    expect(((await ownPrivate.json()) as { task: unknown }).task).not.toBeNull();
  });

  it('returns task null after losing task access but keeps the todo', async () => {
    const { admin, memberA, memberB, project, task } = await setup();
    const created = await createTodo(memberA.cookie, { text: 'Attached', taskId: task.id });
    const todo = (await created.json()) as { id: string; task: unknown };
    expect(todo.task).not.toBeNull();

    const removed = await call(admin.cookie, `/projects/${project.id}/members/${memberA.user.id}`, {
      method: 'DELETE',
    });
    expect(removed.status).toBe(204);

    const after = await listTodos(memberA.cookie);
    expect(after.items.map((item) => item.id)).toContain(todo.id);
    expect(after.items.find((item) => item.id === todo.id)?.task).toBeNull();
    void memberB;
  });

  it('orders todos consistently under repeated moves and toggles done', async () => {
    const { memberA } = await setup();
    const a = (await (await createTodo(memberA.cookie, { text: 'A' })).json()) as { id: string };
    const b = (await (await createTodo(memberA.cookie, { text: 'B' })).json()) as { id: string };
    const c = (await (await createTodo(memberA.cookie, { text: 'C' })).json()) as { id: string };

    expect((await listTodos(memberA.cookie)).items.map((item) => item.text)).toEqual([
      'A',
      'B',
      'C',
    ]);

    const move = (id: string, afterId: string | null) =>
      call(memberA.cookie, `/todos/${id}/move`, {
        method: 'POST',
        body: JSON.stringify({ afterId }),
      });

    expect((await move(c.id, null)).status).toBe(200);
    expect((await listTodos(memberA.cookie)).items.map((item) => item.text)).toEqual([
      'C',
      'A',
      'B',
    ]);
    expect((await move(c.id, a.id)).status).toBe(200);
    expect((await listTodos(memberA.cookie)).items.map((item) => item.text)).toEqual([
      'A',
      'C',
      'B',
    ]);
    for (let index = 0; index < 6; index += 1) {
      expect((await move(a.id, b.id)).status).toBe(200);
      expect((await move(a.id, null)).status).toBe(200);
    }
    expect((await listTodos(memberA.cookie)).items.map((item) => item.text)).toEqual([
      'A',
      'C',
      'B',
    ]);

    const done = await call(memberA.cookie, `/todos/${a.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ done: true }),
    });
    expect(done.status).toBe(200);
    const doneTodo = (await done.json()) as { done: boolean; doneAt: number | null };
    expect(doneTodo.done).toBe(true);
    expect(doneTodo.doneAt).toBeTypeOf('number');

    const doneFilter = await listTodos(memberA.cookie, '?done=true');
    expect(doneFilter.items.map((item) => item.id)).toEqual([a.id]);
    const standalone = await listTodos(memberA.cookie, '?standalone=true');
    expect(standalone.items).toHaveLength(3);

    const reopened = await call(memberA.cookie, `/todos/${a.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ done: false }),
    });
    expect(((await reopened.json()) as { doneAt: number | null }).doneAt).toBeNull();

    expect((await call(memberA.cookie, `/todos/${a.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await listTodos(memberA.cookie)).items.map((item) => item.id)).not.toContain(a.id);
  });
});
