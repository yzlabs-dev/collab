import { MessageDto } from '@collab/shared';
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
} as unknown as Env;
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

type Actor = { id: string; cookie: string | null };

let run = 0;

async function makeActor(role: 'admin' | 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `perm-message-${role}-${Date.now()}-${run}@example.com`,
    role,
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

async function createChannel(owner: Actor, name: string): Promise<string> {
  const response = await call(owner, '/channels', {
    method: 'POST',
    body: JSON.stringify({ kind: 'workspace', name: `${name} ${Date.now()} ${run}` }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function join(actor: Actor, channelId: string): Promise<void> {
  expect((await call(actor, `/channels/${channelId}/join`, { method: 'POST' })).status).toBe(200);
}

async function send(actor: Actor, channelId: string, body: string): Promise<MessageDto> {
  const response = await call(actor, `/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ clientMsgId: `perm-${Date.now()}-${run}-${body}`, body }),
  });
  expect(response.status).toBe(201);
  return MessageDto.parse(await response.json());
}

describe('message permission matrix', () => {
  it('enforces membership, author-only edits, author/admin deletes and DM privacy', async () => {
    const adminMember = await makeActor('admin');
    const adminOutside = await makeActor('admin');
    const author = await makeActor('member');
    const member = await makeActor('member');
    const outsider = await makeActor('member');
    const anon: Actor = { id: '', cookie: null };

    const channelId = await createChannel(author, 'Perm messages');
    await join(member, channelId);
    await join(adminMember, channelId);

    expect((await call(anon, `/channels/${channelId}/messages`)).status).toBe(401);
    expect(
      (
        await call(anon, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ clientMsgId: 'anon', body: 'nope' }),
        })
      ).status,
    ).toBe(401);

    expect((await call(outsider, `/channels/${channelId}/messages`)).status).toBe(404);
    expect(
      (
        await call(outsider, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ clientMsgId: 'outsider', body: 'nope' }),
        })
      ).status,
    ).toBe(404);
    expect((await call(member, `/channels/${channelId}/messages`)).status).toBe(200);

    const message = await send(author, channelId, 'matrix message');

    expect(
      (
        await call(member, `/messages/${message.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ body: 'hijack' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(author, `/messages/${message.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ body: 'edited by author' }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(outsider, `/messages/${message.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ body: 'hijack' }),
        })
      ).status,
    ).toBe(404);

    expect((await call(member, `/messages/${message.id}`, { method: 'DELETE' })).status).toBe(403);
    expect((await call(adminOutside, `/messages/${message.id}`, { method: 'DELETE' })).status).toBe(
      404,
    );

    const reactionPath = `/messages/${message.id}/reactions/${encodeURIComponent('👍')}`;
    expect((await call(anon, reactionPath, { method: 'PUT' })).status).toBe(401);
    expect((await call(outsider, reactionPath, { method: 'PUT' })).status).toBe(404);
    expect((await call(member, reactionPath, { method: 'PUT' })).status).toBe(200);

    expect((await call(adminMember, `/messages/${message.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );

    const dmResponse = await call(author, '/dms', {
      method: 'POST',
      body: JSON.stringify({ userId: member.id }),
    });
    expect(dmResponse.status).toBe(200);
    const dm = (await dmResponse.json()) as { id: string };
    const dmMessage = await send(author, dm.id, 'dm only');

    for (const outside of [adminMember, adminOutside, outsider]) {
      expect((await call(outside, `/channels/${dm.id}/messages`)).status).toBe(404);
      expect(
        (
          await call(outside, `/channels/${dm.id}/messages`, {
            method: 'POST',
            body: JSON.stringify({ clientMsgId: 'dm-nope', body: 'nope' }),
          })
        ).status,
      ).toBe(404);
      expect((await call(outside, `/messages/${dmMessage.id}`, { method: 'DELETE' })).status).toBe(
        404,
      );
    }
  });

  it('rejects writes but keeps history readable in an archived channel', async () => {
    const owner = await makeActor('member');
    const channelId = await createChannel(owner, 'Perm archived');
    await send(owner, channelId, 'archived fixture');

    expect(
      (
        await call(owner, `/channels/${channelId}`, {
          method: 'PATCH',
          body: JSON.stringify({ archived: true }),
        })
      ).status,
    ).toBe(200);
    expect((await call(owner, `/channels/${channelId}/messages`)).status).toBe(200);
    expect(
      (
        await call(owner, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ clientMsgId: 'archived', body: 'nope' }),
        })
      ).status,
    ).toBe(409);
  });
});
