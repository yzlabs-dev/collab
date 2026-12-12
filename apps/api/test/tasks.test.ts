import { env } from 'cloudflare:test';
import { and, eq, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { activityEvents, projects, tasks } from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const db = createDb((env as unknown as Env).DB);
const origin = 'http://localhost:8787';
const sent: unknown[] = [];
const bindings = {
  ...env,
  Q_EVENTS: {
    sendBatch: async (items: Iterable<{ body: unknown }>) => {
      for (const item of items) sent.push(item.body);
    },
  },
};
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

let run = 0;

async function actor(role: 'admin' | 'member' = 'member') {
  run += 1;
  const user = await makeUser(db, {
    email: `task-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { user, cookie: `session=${token}` };
}

async function call(path: string, init: RequestInit & { cookie: string }) {
  const { cookie, ...rest } = init;
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...rest,
      headers: {
        'content-type': 'application/json',
        origin,
        cookie,
        'x-requested-with': 'collab',
        ...(rest.headers ?? {}),
      },
    }),
    bindings as unknown as Env,
    ctx,
  );
}

async function projectFor(admin: { cookie: string }, memberIds: string[] = []) {
  const response = await call('/projects', {
    method: 'POST',
    cookie: admin.cookie,
    body: JSON.stringify({ name: `Tasks ${Date.now()} ${Math.random()}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

async function createTask(cookie: string, body: Record<string, unknown>) {
  const response = await call('/tasks', {
    method: 'POST',
    cookie,
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as {
    id: string;
    visibility: string;
    status: string;
    version: number;
    position: string;
  };
}

describe('tasks API', () => {
  beforeAll(() => {
    sent.length = 0;
  });

  it('forces personal tasks private and hides them from other users', async () => {
    const author = await actor();
    const other = await actor();
    const personal = await createTask(author.cookie, { title: 'My secret list' });
    expect(personal.visibility).toBe('private');

    const mine = (await (
      await call('/tasks?scope=personal', { cookie: author.cookie })
    ).json()) as { items: { id: string }[] };
    expect(mine.items.map((task) => task.id)).toContain(personal.id);

    const theirs = (await (
      await call('/tasks?scope=personal', { cookie: other.cookie })
    ).json()) as { items: { id: string }[] };
    expect(theirs.items.map((task) => task.id)).not.toContain(personal.id);
    expect((await call(`/tasks/${personal.id}`, { cookie: other.cookie })).status).toBe(404);
    expect((await call(`/tasks?q=secret`, { cookie: other.cookie })).status).toBe(200);
    const search = (await (await call('/tasks?q=secret', { cookie: other.cookie })).json()) as {
      items: unknown[];
    };
    expect(search.items).toHaveLength(0);
  });

  it('enforces task references and optimistic versions', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const a = await projectFor(admin, [member.user.id]);
    const b = await projectFor(admin);
    const milestoneB = await call(`/projects/${b.id}/milestones`, {
      method: 'POST',
      cookie: admin.cookie,
      body: JSON.stringify({ title: 'Other project milestone' }),
    });
    const milestone = (await milestoneB.json()) as { id: string };

    const invalid = await call('/tasks', {
      method: 'POST',
      cookie: admin.cookie,
      body: JSON.stringify({ projectId: a.id, title: 'Bad', milestoneId: milestone.id }),
    });
    expect(invalid.status).toBe(422);

    const stranger = await actor();
    const badAssignee = await call('/tasks', {
      method: 'POST',
      cookie: admin.cookie,
      body: JSON.stringify({ projectId: a.id, title: 'Bad', assigneeId: stranger.user.id }),
    });
    expect(badAssignee.status).toBe(422);

    const task = await createTask(admin.cookie, {
      projectId: a.id,
      title: 'Versioned',
      assigneeId: member.user.id,
      status: 'todo',
    });
    const first = await call(`/tasks/${task.id}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: JSON.stringify({ version: task.version, status: 'in_progress' }),
    });
    expect(first.status).toBe(200);
    const stale = await call(`/tasks/${task.id}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: JSON.stringify({ version: task.version, status: 'done' }),
    });
    expect(stale.status).toBe(409);
    const body = (await stale.json()) as {
      error: { code: string; details?: { task?: { status: string } } };
    };
    expect(body.error.code).toBe('version_conflict');
    expect(body.error.details?.task?.status).toBe('in_progress');
  });

  it('keeps private tasks out of lists, search, progress and activity until published', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const outsider = await actor();
    const project = await projectFor(admin, [member.user.id]);

    const secret = await createTask(admin.cookie, {
      projectId: project.id,
      title: 'Hidden diamond',
      visibility: 'private',
    });
    expect(secret.visibility).toBe('private');

    const memberList = (await (
      await call(`/tasks?projectId=${project.id}`, { cookie: member.cookie })
    ).json()) as { items: { id: string }[] };
    expect(memberList.items.map((task) => task.id)).not.toContain(secret.id);
    const memberSearch = (await (
      await call(`/tasks?q=diamond`, { cookie: member.cookie })
    ).json()) as { items: unknown[] };
    expect(memberSearch.items).toHaveLength(0);
    expect((await call(`/tasks/${secret.id}`, { cookie: member.cookie })).status).toBe(404);
    expect((await call(`/tasks/${secret.id}`, { cookie: outsider.cookie })).status).toBe(404);

    const eventsBefore = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.entityId, secret.id));
    expect(eventsBefore).toHaveLength(0);

    const progress = (await (await call('/me/progress', { cookie: admin.cookie })).json()) as {
      overall: { total: number };
    };
    expect(progress.overall.total).toBe(0);

    const published = await call(`/tasks/${secret.id}/publish`, {
      method: 'POST',
      cookie: admin.cookie,
    });
    expect(published.status).toBe(200);

    const nowVisible = (await (
      await call(`/tasks?projectId=${project.id}`, { cookie: member.cookie })
    ).json()) as { items: { id: string }[] };
    expect(nowVisible.items.map((task) => task.id)).toContain(secret.id);
    const search = (await (await call(`/tasks?q=diamond`, { cookie: member.cookie })).json()) as {
      items: { id: string }[];
    };
    expect(search.items.map((task) => task.id)).toContain(secret.id);
  });

  it('moves tasks atomically without duplicate positions', async () => {
    const admin = await actor('admin');
    const project = await projectFor(admin);
    const list = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        createTask(admin.cookie, {
          projectId: project.id,
          title: `Card ${index}`,
          status: 'todo',
        }),
      ),
    );

    await Promise.all(
      list.map((task) =>
        call(`/tasks/${task.id}/move`, {
          method: 'POST',
          cookie: admin.cookie,
          body: JSON.stringify({ status: 'in_progress', afterId: null }),
        }),
      ),
    );

    const rows = await db.all<{ position: string; count: number }>(
      sql`select position, count(*) as count from tasks
          where project_id = ${project.id} and status = 'in_progress' and deleted_at is null
          group by position`,
    );
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.count === 1)).toBe(true);

    const board = (await (
      await call(`/tasks?projectId=${project.id}&view=board`, { cookie: admin.cookie })
    ).json()) as { items: { status: string }[] };
    expect(board.items.filter((task) => task.status === 'in_progress')).toHaveLength(5);
  });

  it('reports member and project task progress from public assigned tasks only', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const project = await projectFor(admin, [member.user.id]);
    const done = await createTask(admin.cookie, {
      projectId: project.id,
      title: 'Done',
      assigneeId: member.user.id,
    });
    await createTask(admin.cookie, {
      projectId: project.id,
      title: 'Open',
      assigneeId: member.user.id,
    });
    await createTask(admin.cookie, {
      projectId: project.id,
      title: 'Private done',
      assigneeId: admin.user.id,
      visibility: 'private',
      status: 'done',
    });
    await call(`/tasks/${done.id}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: JSON.stringify({ version: 1, status: 'done' }),
    });

    const overview = (await (
      await call(`/projects/${project.id}/overview`, { cookie: admin.cookie })
    ).json()) as {
      taskCounts: { total: number; done: number };
      memberProgress: { userId: string; done: number; total: number }[];
    };
    expect(overview.taskCounts).toEqual({ total: 2, done: 1 });
    const progress = overview.memberProgress.find((entry) => entry.userId === member.user.id);
    expect(progress).toEqual({
      userId: member.user.id,
      name: expect.any(String),
      done: 1,
      total: 2,
    });

    const me = (await (await call('/me/progress', { cookie: member.cookie })).json()) as {
      overall: { total: number; done: number; percent: number };
    };
    expect(me.overall).toEqual({ total: 2, done: 1, percent: 50 });
  });

  it('clears milestone_id when a milestone is deleted', async () => {
    const admin = await actor('admin');
    const project = await projectFor(admin);
    const milestoneResponse = await call(`/projects/${project.id}/milestones`, {
      method: 'POST',
      cookie: admin.cookie,
      body: JSON.stringify({ title: 'Temp' }),
    });
    const milestone = (await milestoneResponse.json()) as { id: string };
    const task = await createTask(admin.cookie, {
      projectId: project.id,
      title: 'Attached',
      milestoneId: milestone.id,
    });
    expect(
      (await call(`/milestones/${milestone.id}`, { method: 'DELETE', cookie: admin.cookie }))
        .status,
    ).toBe(204);
    const detail = (await (await call(`/tasks/${task.id}`, { cookie: admin.cookie })).json()) as {
      milestoneId: string | null;
    };
    expect(detail.milestoneId).toBeNull();
  });

  it('hides archived writes and enforces delete rights', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const outsider = await actor();
    const project = await projectFor(admin, [member.user.id]);
    const own = await createTask(member.cookie, {
      projectId: project.id,
      title: 'Member task',
    });
    const adminTask = await createTask(admin.cookie, {
      projectId: project.id,
      title: 'Admin task',
    });

    expect(
      (await call(`/tasks/${own.id}`, { method: 'DELETE', cookie: member.cookie })).status,
    ).toBe(204);
    expect(
      (await call(`/tasks/${adminTask.id}`, { method: 'DELETE', cookie: member.cookie })).status,
    ).toBe(403);
    expect(
      (await call(`/tasks/${adminTask.id}`, { method: 'DELETE', cookie: outsider.cookie })).status,
    ).toBe(404);

    await call(`/projects/${project.id}/archive`, { method: 'POST', cookie: admin.cookie });
    const archived = await call('/tasks', {
      method: 'POST',
      cookie: member.cookie,
      body: JSON.stringify({ projectId: project.id, title: 'Nope' }),
    });
    expect(archived.status).toBe(409);
    const board = await call(`/tasks?projectId=${project.id}`, { cookie: member.cookie });
    expect(board.status).toBe(200);

    const outsiderCreate = await call('/tasks', {
      method: 'POST',
      cookie: outsider.cookie,
      body: JSON.stringify({ projectId: project.id, title: 'Nope' }),
    });
    expect(outsiderCreate.status).toBe(404);
  });

  it('lets an admin outside read public tasks but never a private task', async () => {
    const admin = await actor('admin');
    const outside = await actor('admin');
    const project = await projectFor(admin);
    const publicTask = await createTask(admin.cookie, { projectId: project.id, title: 'Public' });
    const privateTask = await createTask(admin.cookie, {
      projectId: project.id,
      title: 'Private',
      visibility: 'private',
    });

    expect((await call(`/tasks/${publicTask.id}`, { cookie: outside.cookie })).status).toBe(200);
    expect((await call(`/tasks/${privateTask.id}`, { cookie: outside.cookie })).status).toBe(404);

    const projectRows = await db.select().from(projects).where(eq(projects.id, project.id));
    expect(projectRows).toHaveLength(1);
    const taskRows = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.projectId, project.id), eq(tasks.visibility, 'public')));
    expect(taskRows).toHaveLength(1);
  });
});
