import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { createDb } from '../../src/db/client';
import type { Env } from '../../src/env';
import { createSession } from '../../src/services/sessions';
import { makeUser } from '../factories/users';

const db = createDb((env as unknown as Env).DB);
const origin = 'http://localhost:8787';
const bindings = env as unknown as Env;
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

type Actor = { id: string; cookie: string | null };

let run = 0;

async function makeActor(role: 'admin' | 'member', disabled = false): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `perm-task-${Date.now()}-${run}@example.com`,
    role,
    ...(disabled ? { status: 'disabled' as const } : {}),
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, cookie: `session=${token}` };
}

async function call(actor: Actor, path: string, init: RequestInit = {}) {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        'x-requested-with': 'collab',
        ...(actor.cookie ? { cookie: actor.cookie } : {}),
        ...(init.headers ?? {}),
      },
    }),
    bindings,
    ctx,
  );
}

describe('task permission matrix', () => {
  it('matches the documented outcomes for read, list, create, update, delete and publish', async () => {
    const adminMember = await makeActor('admin');
    const adminOutside = await makeActor('admin');
    const memberA = await makeActor('member');
    const memberA2 = await makeActor('member');
    const memberB = await makeActor('member');
    const anon: Actor = { id: '', cookie: null };

    const projectAResponse = await call(adminMember, '/projects', {
      method: 'POST',
      body: JSON.stringify({
        name: `Permissions A ${Date.now()}`,
        memberIds: [memberA.id, memberA2.id],
      }),
    });
    expect(projectAResponse.status).toBe(201);
    const projectA = (await projectAResponse.json()) as { id: string };
    const projectBResponse = await call(adminMember, '/projects', {
      method: 'POST',
      body: JSON.stringify({ name: `Permissions B ${Date.now()}`, memberIds: [memberB.id] }),
    });
    const projectB = (await projectBResponse.json()) as { id: string };

    const publicTask = (await (
      await call(memberA, '/tasks', {
        method: 'POST',
        body: JSON.stringify({ projectId: projectA.id, title: 'Public fixture' }),
      })
    ).json()) as { id: string };
    const privateTask = (await (
      await call(memberA, '/tasks', {
        method: 'POST',
        body: JSON.stringify({
          projectId: projectA.id,
          title: 'Private fixture',
          visibility: 'private',
        }),
      })
    ).json()) as { id: string };
    const personalTask = (await (
      await call(memberA, '/tasks', {
        method: 'POST',
        body: JSON.stringify({ title: 'Personal fixture' }),
      })
    ).json()) as { id: string };

    const readers: [string, Actor, Record<string, number>][] = [
      ['adminMember', adminMember, { public: 200, private: 404, personal: 404 }],
      ['adminOutside', adminOutside, { public: 200, private: 404, personal: 404 }],
      ['memberA', memberA, { public: 200, private: 200, personal: 200 }],
      ['memberA2', memberA2, { public: 200, private: 404, personal: 404 }],
      ['memberB', memberB, { public: 404, private: 404, personal: 404 }],
      ['anon', anon, { public: 401, private: 401, personal: 401 }],
    ];

    for (const [name, actor, expected] of readers) {
      expect((await call(actor, `/tasks/${publicTask.id}`)).status, `${name} public read`).toBe(
        expected.public,
      );
      expect((await call(actor, `/tasks/${privateTask.id}`)).status, `${name} private read`).toBe(
        expected.private,
      );
      expect((await call(actor, `/tasks/${personalTask.id}`)).status, `${name} personal read`).toBe(
        expected.personal,
      );

      const list = await call(actor, `/tasks?projectId=${projectA.id}`);
      if (actor.cookie) {
        expect(list.status, `${name} list`).toBe(200);
        const items = ((await list.json()) as { items: { id: string }[] }).items;
        const ids = items.map((task) => task.id);
        expect(ids.includes(publicTask.id), `${name} sees public`).toBe(name !== 'memberB');
        expect(ids.includes(privateTask.id), `${name} sees private`).toBe(name === 'memberA');
      } else {
        expect(list.status).toBe(401);
      }
    }

    const creators: [string, Actor, number][] = [
      ['adminMember', adminMember, 201],
      ['adminOutside', adminOutside, 201],
      ['memberA', memberA, 201],
      ['memberA2', memberA2, 201],
      ['memberB', memberB, 404],
      ['anon', anon, 401],
    ];
    for (const [name, actor, expected] of creators) {
      const response = await call(actor, '/tasks', {
        method: 'POST',
        body: JSON.stringify({ projectId: projectA.id, title: `${name} create` }),
      });
      expect(response.status, `${name} create`).toBe(expected);
    }

    // Updates: public → any project member/admin; private/personal → author only.
    for (const [name, actor] of readers) {
      const fresh = (await (
        await call(memberA, '/tasks', {
          method: 'POST',
          body: JSON.stringify({ projectId: projectA.id, title: `${name} public update` }),
        })
      ).json()) as { id: string };
      const response = await call(actor, `/tasks/${fresh.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ version: 1, title: `${name} changed` }),
      });
      const allowed =
        name === 'adminMember' ||
        name === 'adminOutside' ||
        name === 'memberA' ||
        name === 'memberA2';
      expect(response.status, `${name} public update`).toBe(
        allowed ? 200 : name === 'anon' ? 401 : 404,
      );
    }

    for (const [name, actor] of readers) {
      const response = await call(actor, `/tasks/${privateTask.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ version: 1, title: `${name} private` }),
      });
      expect(response.status, `${name} private update`).toBe(
        name === 'memberA' ? 200 : name === 'anon' ? 401 : 404,
      );
    }

    // Delete: public → author or admin; private/personal → author only.
    for (const [name, actor] of readers) {
      const fresh = (await (
        await call(memberA, '/tasks', {
          method: 'POST',
          body: JSON.stringify({ projectId: projectA.id, title: `${name} delete` }),
        })
      ).json()) as { id: string };
      const response = await call(actor, `/tasks/${fresh.id}`, { method: 'DELETE' });
      const expected =
        name === 'anon' || name === 'memberB'
          ? name === 'anon'
            ? 401
            : 404
          : name === 'memberA' || name === 'adminMember' || name === 'adminOutside'
            ? 204
            : 403;
      expect(response.status, `${name} public delete`).toBe(expected);
    }

    // Publish: only the private task's author.
    for (const [name, actor] of readers) {
      const fresh = (await (
        await call(memberA, '/tasks', {
          method: 'POST',
          body: JSON.stringify({
            projectId: projectA.id,
            title: `${name} publish`,
            visibility: 'private',
          }),
        })
      ).json()) as { id: string };
      const response = await call(actor, `/tasks/${fresh.id}/publish`, { method: 'POST' });
      const expected = name === 'memberA' ? 200 : name === 'anon' ? 401 : 404;
      expect(response.status, `${name} publish`).toBe(expected);
    }

    // Archived project: reads work, writes return 409 project_archived.
    await call(adminMember, `/projects/${projectA.id}/archive`, { method: 'POST' });
    expect((await call(memberA, `/tasks/${publicTask.id}`)).status).toBe(200);
    const archivedWrite = await call(memberA, '/tasks', {
      method: 'POST',
      body: JSON.stringify({ projectId: projectA.id, title: 'Archived' }),
    });
    expect(archivedWrite.status).toBe(409);

    // Cross-project isolation and dangling project B.
    expect((await call(memberB, `/tasks?projectId=${projectA.id}`)).status).toBe(200);
    const projectBTasks = (await (
      await call(memberB, `/tasks?projectId=${projectB.id}`)
    ).json()) as { items: unknown[] };
    expect(projectBTasks.items).toHaveLength(0);
  });
});
