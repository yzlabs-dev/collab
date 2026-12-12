import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { createDb } from '../../src/db/client';
import type { Env } from '../../src/env';
import { createSession } from '../../src/services/sessions';
import { makeUser } from '../factories/users';

const db = createDb((env as unknown as Env).DB);
const origin = 'http://localhost:8787';
const bindings = {
  ...env,
  Q_EVENTS: { sendBatch: async () => {} },
};
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

type Actor = { id: string; cookie: string | null };

let sequence = 0;

async function makeActor(role: 'admin' | 'member', disabled = false): Promise<Actor> {
  sequence += 1;
  const user = await makeUser(db, {
    email: `perm-channel-${role}-${Date.now()}-${sequence}@example.com`,
    role,
    ...(disabled ? { status: 'disabled' as const } : {}),
  });
  if (disabled) return { id: user.id, cookie: null };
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
    bindings as unknown as Env,
    ctx,
  );
}

async function project(admin: Actor, memberIds: string[]) {
  const response = await call(admin, '/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Channel perms ${Date.now()} ${sequence}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

describe('channel permission matrix', () => {
  it('matches the documented outcomes for read, create, manage, join and DMs', async () => {
    const adminMember = await makeActor('admin');
    const adminOutside = await makeActor('admin');
    const memberA = await makeActor('member');
    const memberB = await makeActor('member');
    const outsider = await makeActor('member');
    const disabled = await makeActor('member', true);
    const anon: Actor = { id: '', cookie: null };

    expect((await call(anon, '/channels')).status).toBe(401);
    expect(
      (
        await call(anon, '/channels', {
          method: 'POST',
          body: JSON.stringify({ kind: 'workspace', name: 'anon' }),
        })
      ).status,
    ).toBe(401);
    expect(
      (await call(anon, '/dms', { method: 'POST', body: JSON.stringify({ userId: memberA.id }) }))
        .status,
    ).toBe(401);

    const projectA = await project(adminMember, [memberA.id, memberB.id]);

    const projectChannelResponse = await call(memberA, '/channels', {
      method: 'POST',
      body: JSON.stringify({ kind: 'project', projectId: projectA.id, name: 'Ops' }),
    });
    expect(projectChannelResponse.status).toBe(201);
    const projectChannel = (await projectChannelResponse.json()) as { id: string };

    // Reads: members only. Admins join lazily when they open the project.
    expect((await call(memberB, `/channels/${projectChannel.id}`)).status).toBe(200);
    expect((await call(adminMember, `/channels/${projectChannel.id}`)).status).toBe(404);
    expect((await call(adminMember, `/projects/${projectA.id}`)).status).toBe(200);
    expect((await call(adminMember, `/channels/${projectChannel.id}`)).status).toBe(200);
    expect((await call(outsider, `/channels/${projectChannel.id}`)).status).toBe(404);

    // Members outside the project cannot create channels; admins with project
    // access may (`AUTH_AND_PERMISSIONS.md` §7, Admin*).
    expect(
      (
        await call(outsider, '/channels', {
          method: 'POST',
          body: JSON.stringify({ kind: 'project', projectId: projectA.id, name: 'Blocked' }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(adminOutside, '/channels', {
          method: 'POST',
          body: JSON.stringify({ kind: 'project', projectId: projectA.id, name: 'Admin made' }),
        })
      ).status,
    ).toBe(201);

    // Management: creator or admin; members cannot.
    expect(
      (
        await call(memberB, `/channels/${projectChannel.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ topic: 'Nope' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(memberA, `/channels/${projectChannel.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ topic: 'Allowed' }),
        })
      ).status,
    ).toBe(200);

    // Join/leave only workspace channels.
    expect(
      (await call(memberA, `/channels/${projectChannel.id}/leave`, { method: 'POST' })).status,
    ).toBe(404);
    const workspace = (await (
      await call(memberA, '/channels', {
        method: 'POST',
        body: JSON.stringify({ kind: 'workspace', name: `Perm ${Date.now()}` }),
      })
    ).json()) as { id: string };
    expect(
      (await call(outsider, `/channels/${workspace.id}/join`, { method: 'POST' })).status,
    ).toBe(200);
    expect(
      (await call(outsider, `/channels/${workspace.id}/leave`, { method: 'POST' })).status,
    ).toBe(204);

    // DMs: participants only; admins and disabled users are excluded.
    const dmResponse = await call(memberA, '/dms', {
      method: 'POST',
      body: JSON.stringify({ userId: memberB.id }),
    });
    expect(dmResponse.status).toBe(200);
    const dm = (await dmResponse.json()) as { id: string };
    expect((await call(memberB, `/channels/${dm.id}`)).status).toBe(200);
    expect((await call(adminMember, `/channels/${dm.id}`)).status).toBe(404);
    expect((await call(adminOutside, `/channels/${dm.id}`)).status).toBe(404);
    expect(
      (
        await call(memberA, '/dms', {
          method: 'POST',
          body: JSON.stringify({ userId: disabled.id }),
        })
      ).status,
    ).toBe(404);

    // Side chats: readable parents only; private items stay author-only.
    const publicTask = (await (
      await call(memberA, '/tasks', {
        method: 'POST',
        body: JSON.stringify({ projectId: projectA.id, title: 'Public' }),
      })
    ).json()) as { id: string };
    const privateTask = (await (
      await call(memberA, '/tasks', {
        method: 'POST',
        body: JSON.stringify({ projectId: projectA.id, title: 'Private', visibility: 'private' }),
      })
    ).json()) as { id: string };

    for (const actor of [memberB, adminMember]) {
      expect(
        (
          await call(actor, '/side-chats', {
            method: 'POST',
            body: JSON.stringify({ parentType: 'task', parentId: publicTask.id }),
          })
        ).status,
      ).toBe(201);
    }
    for (const actor of [memberB, adminMember, outsider]) {
      expect(
        (
          await call(actor, '/side-chats', {
            method: 'POST',
            body: JSON.stringify({ parentType: 'task', parentId: privateTask.id }),
          })
        ).status,
      ).toBe(404);
    }
  });
});
