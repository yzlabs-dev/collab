import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { activityEvents } from '../src/db/schema';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const db = createDb((env as unknown as { DB: D1Database }).DB);
const sent: unknown[] = [];

function bindings() {
  return {
    ...env,
    Q_EVENTS: {
      sendBatch: async (items: Iterable<{ body: unknown }>) => {
        for (const item of items) sent.push(item.body);
      },
    },
  };
}

async function actor(email: string, role: 'admin' | 'member' = 'member') {
  const user = await makeUser(db, { email, role });
  const session = await createSession(
    db,
    user,
    new Request('https://collab.test/', { headers: { 'user-agent': 'vitest' } }),
  );
  return {
    user,
    cookie: `session=${session.token}`,
    headers: { cookie: `session=${session.token}` },
  };
}

async function request(path: string, init: RequestInit & { cookie: string }) {
  const { cookie, ...rest } = init;
  return app.fetch(
    new Request(`https://collab.test/api/v1${path}`, {
      ...rest,
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:8787',
        cookie,
        'x-requested-with': 'collab',
        ...(rest.headers ?? {}),
      },
    }),
    bindings(),
    {} as ExecutionContext,
  );
}

let run = 0;

async function setupProject() {
  run += 1;
  const suffix = `${Date.now()}-${run}`;
  const admin = await actor(`milestone-admin-${suffix}@example.com`, 'admin');
  const member = await actor(`milestone-member-${suffix}@example.com`);
  const outsider = await actor(`milestone-outsider-${suffix}@example.com`);
  const created = await request('/projects', {
    method: 'POST',
    cookie: admin.cookie,
    body: JSON.stringify({ name: 'Milestoneland', memberIds: [member.user.id] }),
  });
  expect(created.status).toBe(201);
  const project = (await created.json()) as { id: string };
  return { admin, member, outsider, project };
}

async function createMilestone(cookie: string, projectId: string, title: string) {
  const response = await request(`/projects/${projectId}/milestones`, {
    method: 'POST',
    cookie,
    body: JSON.stringify({ title }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; position: string; percent: number };
}

describe('milestones API', () => {
  beforeAll(() => {
    sent.length = 0;
  });

  it('creates at the end, lists in order, and reorders consistently', async () => {
    const { admin, project } = await setupProject();
    const a = await createMilestone(admin.cookie, project.id, 'A');
    const b = await createMilestone(admin.cookie, project.id, 'B');
    const c = await createMilestone(admin.cookie, project.id, 'C');

    let list = (await (
      await request(`/projects/${project.id}/milestones`, { cookie: admin.cookie })
    ).json()) as { id: string }[];
    expect(list.map((row) => row.id)).toEqual([a.id, b.id, c.id]);

    const move = () =>
      request(`/milestones/${c.id}/move`, {
        method: 'POST',
        cookie: admin.cookie,
        body: JSON.stringify({ afterId: null }),
      });
    expect((await move()).status).toBe(200);
    expect((await move()).status).toBe(200);
    list = (await (
      await request(`/projects/${project.id}/milestones`, { cookie: admin.cookie })
    ).json()) as { id: string }[];
    expect(list.map((row) => row.id)).toEqual([c.id, a.id, b.id]);

    for (let index = 0; index < 12; index += 1) {
      const target = index % 2 === 0 ? a.id : b.id;
      const moved = await request(`/milestones/${c.id}/move`, {
        method: 'POST',
        cookie: admin.cookie,
        body: JSON.stringify({ afterId: target }),
      });
      expect(moved.status).toBe(200);
    }
    list = (await (
      await request(`/projects/${project.id}/milestones`, { cookie: admin.cookie })
    ).json()) as { id: string }[];
    expect(list[list.length - 1]?.id).toBe(c.id);
  });

  it('reports zero percent without tasks and project progress from milestone status', async () => {
    const { admin, project } = await setupProject();
    const milestone = await createMilestone(admin.cookie, project.id, 'Ship');

    const detail = (await (
      await request(`/milestones/${milestone.id}`, { cookie: admin.cookie })
    ).json()) as { percent: number; taskCounts: { total: number } };
    expect(detail.percent).toBe(0);
    expect(detail.taskCounts.total).toBe(0);

    const before = (await (
      await request(`/projects/${project.id}`, { cookie: admin.cookie })
    ).json()) as { progress: number };
    expect(before.progress).toBe(0);

    const completed = await request(`/milestones/${milestone.id}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: JSON.stringify({ status: 'completed' }),
    });
    expect(completed.status).toBe(200);
    const body = (await completed.json()) as { completedAt: number | null };
    expect(body.completedAt).toBeTypeOf('number');

    const after = (await (
      await request(`/projects/${project.id}`, { cookie: admin.cookie })
    ).json()) as { progress: number };
    expect(after.progress).toBe(100);
    const overview = (await (
      await request(`/projects/${project.id}/overview`, { cookie: admin.cookie })
    ).json()) as { milestoneCounts: { total: number; completed: number } };
    expect(overview.milestoneCounts).toEqual({ total: 1, completed: 1 });
  });

  it('emits exactly one completion event across retries', async () => {
    const { admin, project } = await setupProject();
    const milestone = await createMilestone(admin.cookie, project.id, 'Once');
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await request(`/milestones/${milestone.id}`, {
        method: 'PATCH',
        cookie: admin.cookie,
        body: JSON.stringify({ status: 'completed' }),
      });
      expect(response.status).toBe(200);
    }
    const events = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.entityId, milestone.id));
    expect(events.filter((event) => event.type === 'milestone.completed')).toHaveLength(1);

    await request(`/milestones/${milestone.id}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: JSON.stringify({ status: 'open' }),
    });
    await request(`/milestones/${milestone.id}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: JSON.stringify({ status: 'completed' }),
    });
    const afterReopen = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.entityId, milestone.id));
    expect(afterReopen.filter((event) => event.type === 'milestone.completed')).toHaveLength(2);
  });

  it('enforces membership, archived projects, and delete rights', async () => {
    const { admin, member, outsider, project } = await setupProject();
    expect(
      (await request(`/projects/${project.id}/milestones`, { cookie: outsider.cookie })).status,
    ).toBe(404);
    expect(
      (
        await request(`/projects/${project.id}/milestones`, {
          method: 'POST',
          cookie: outsider.cookie,
          body: JSON.stringify({ title: 'Nope' }),
        })
      ).status,
    ).toBe(404);

    const byMember = await createMilestone(member.cookie, project.id, 'Member made');
    const byAdmin = await createMilestone(admin.cookie, project.id, 'Admin made');

    expect(
      (
        await request(`/milestones/${byAdmin.id}`, {
          method: 'DELETE',
          cookie: member.cookie,
        })
      ).status,
    ).toBe(403);
    expect(
      (await request(`/milestones/${byMember.id}`, { method: 'DELETE', cookie: member.cookie }))
        .status,
    ).toBe(204);

    await request(`/projects/${project.id}/archive`, {
      method: 'POST',
      cookie: admin.cookie,
    });
    expect(
      (
        await request(`/projects/${project.id}/milestones`, {
          method: 'POST',
          cookie: member.cookie,
          body: JSON.stringify({ title: 'Archived' }),
        })
      ).status,
    ).toBe(409);
  });
});
