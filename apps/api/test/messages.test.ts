import {
  AppErrorShape,
  MessageDto,
  MessagePage,
  MessageReactionState,
  SendMessageInput,
} from '@collab/shared';
import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { activityEvents, messages } from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { searchMessages } from '../src/services/messages';
import { makeUser } from './factories/users';
import { connectWebSocket, type TestWebSocketClient, WS_TEST_ORIGIN } from './helpers/ws';

const bindings = {
  ...(env as unknown as Env),
  Q_EVENTS: { sendBatch: async () => {} },
} as unknown as Env;
const db = createDb(bindings.DB);
const CSRF = { 'x-requested-with': 'collab', origin: WS_TEST_ORIGIN };
const IdResponse = z.object({ id: z.string() });

interface TestActor {
  id: string;
  role: 'admin' | 'member';
  cookie: string;
}

const clients: TestWebSocketClient[] = [];
let run = 0;

afterEach(() => {
  for (const client of clients.splice(0)) {
    try {
      client.close();
    } catch {
      // Already closed by the server.
    }
  }
});

async function actor(role: 'admin' | 'member' = 'member'): Promise<TestActor> {
  run += 1;
  const user = await makeUser(db, {
    email: `messages-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(WS_TEST_ORIGIN));
  return { id: user.id, role, cookie: `session=${token}` };
}

async function call(cookie: string, path: string, init: RequestInit = {}): Promise<Response> {
  return app.fetch(
    new Request(`${WS_TEST_ORIGIN}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...CSRF,
        cookie,
        ...(init.headers ?? {}),
      },
    }),
    { ...bindings, RATE_LIMIT_BYPASS: 'false' },
    {
      waitUntil: () => {},
      passThroughOnException: () => {},
    } as unknown as ExecutionContext,
  );
}

async function json<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  return schema.parse(await response.json());
}

async function createChannel(owner: TestActor, name: string): Promise<string> {
  const response = await call(owner.cookie, '/channels', {
    method: 'POST',
    body: JSON.stringify({ kind: 'workspace', name: `${name} ${Date.now()} ${run}` }),
  });
  expect(response.status).toBe(201);
  return (await json(response, IdResponse)).id;
}

async function join(member: TestActor, channelId: string): Promise<void> {
  const response = await call(member.cookie, `/channels/${channelId}/join`, { method: 'POST' });
  expect(response.status).toBe(200);
}

async function send(
  owner: TestActor,
  channelId: string,
  body: string,
  clientMsgId = `msg-${Date.now()}-${run}-${Math.random()}`,
): Promise<MessageDto> {
  const response = await call(owner.cookie, `/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ clientMsgId, body }),
  });
  expect([200, 201]).toContain(response.status);
  return json(response, MessageDto);
}

async function history(member: TestActor, channelId: string, query = ''): Promise<MessagePage> {
  const response = await call(member.cookie, `/channels/${channelId}/messages${query}`);
  expect(response.status).toBe(200);
  return json(response, MessagePage);
}

async function connect(member: TestActor): Promise<TestWebSocketClient> {
  const client = await connectWebSocket({ cookie: member.cookie });
  clients.push(client);
  await client.waitFor('ready');
  return client;
}

function rateKey(userId: string): string {
  const windowStart = Math.floor(Date.now() / 10_000) * 10_000;
  return `rate-limit:messages:user:${userId}:${windowStart}`;
}

/** Allows a test to exceed the message limit without changing production code. */
async function clearRateLimit(member: TestActor): Promise<void> {
  await bindings.KV.delete(rateKey(member.id));
}

/**
 * Marks the current and next fixed windows as exhausted. The worker clock
 * cannot be faked from this process, so this keeps the assertion deterministic
 * across a 10-second window boundary.
 */
async function forceRateLimit(member: TestActor): Promise<void> {
  const base = Math.floor(Date.now() / 10_000) * 10_000;
  for (const offset of [0, 10_000, 20_000]) {
    await bindings.KV.put(`rate-limit:messages:user:${member.id}:${base + offset}`, '10', {
      expirationTtl: 60,
    });
  }
}

function wsMessage(
  client: TestWebSocketClient,
  id: string,
  channelId: string,
  clientMsgId: string,
  body: string,
): void {
  client.send({ t: 'message.send', id, channelId, clientMsgId, body });
}

describe('message persistence and idempotency', () => {
  it('trims bodies, returns the original on a duplicate clientMsgId and broadcasts once', async () => {
    const owner = await actor();
    const other = await actor();
    const channelId = await createChannel(owner, 'Idempotent');
    await join(other, channelId);
    const otherClient = await connect(other);

    const first = await send(owner, channelId, '  hello  ', 'client-dup');
    expect(first.body).toBe('hello');
    expect(first.deleted).toBe(false);
    await otherClient.waitFor('message.created', {
      predicate: (frame) => frame.message.id === first.id,
    });

    const duplicateResponse = await call(owner.cookie, `/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ clientMsgId: 'client-dup', body: 'hello' }),
    });
    expect(duplicateResponse.status).toBe(200);
    const duplicate = await json(duplicateResponse, MessageDto);
    expect(duplicate.id).toBe(first.id);

    await expect(
      otherClient.waitFor('message.created', {
        timeoutMs: 250,
        predicate: (frame) => frame.message.id === first.id,
      }),
    ).rejects.toThrow(/Timed out/);

    const page = await history(other, channelId);
    expect(page.items).toHaveLength(1);
  });

  it('rejects empty and oversized bodies', async () => {
    const owner = await actor();
    const channelId = await createChannel(owner, 'Bodies');

    for (const body of ['   ', 'x'.repeat(4001)]) {
      const response = await call(owner.cookie, `/channels/${channelId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ clientMsgId: 'bad-body', body }),
      });
      expect(response.status).toBe(422);
    }

    const attachmentsOnly = SendMessageInput.safeParse({
      clientMsgId: 'attachments-only',
      body: '',
      attachmentFileIds: ['01ARZ3NDEKTSV4RRFFQ69G5FAV'],
    });
    expect(attachmentsOnly.success).toBe(true);
  });
});

describe('channel permissions', () => {
  it('returns 404 for non-members, removed members and admins outside the channel', async () => {
    const owner = await actor();
    const member = await actor();
    const admin = await actor('admin');
    const channelId = await createChannel(owner, 'Private');
    await join(member, channelId);

    expect((await call(member.cookie, `/channels/${channelId}/messages`)).status).toBe(200);
    expect(
      (
        await call(owner.cookie, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ clientMsgId: 'before-leave', body: 'still here' }),
        })
      ).status,
    ).toBe(201);

    expect((await call(admin.cookie, `/channels/${channelId}/messages`)).status).toBe(404);
    expect(
      (
        await call(admin.cookie, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ clientMsgId: 'admin-send', body: 'nope' }),
        })
      ).status,
    ).toBe(404);

    expect(
      (await call(member.cookie, `/channels/${channelId}/leave`, { method: 'POST' })).status,
    ).toBe(204);
    expect((await call(member.cookie, `/channels/${channelId}/messages`)).status).toBe(404);
    expect(
      (
        await call(member.cookie, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ clientMsgId: 'after-leave', body: 'nope' }),
        })
      ).status,
    ).toBe(404);
  });

  it('rejects writes to archived channels but still serves history', async () => {
    const owner = await actor();
    const channelId = await createChannel(owner, 'Archivable');
    await send(owner, channelId, 'before archive');

    const archived = await call(owner.cookie, `/channels/${channelId}`, {
      method: 'PATCH',
      body: JSON.stringify({ archived: true }),
    });
    expect(archived.status).toBe(200);

    const write = await call(owner.cookie, `/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ clientMsgId: 'archived-send', body: 'nope' }),
    });
    expect(write.status).toBe(409);
    expect((await history(owner, channelId)).items).toHaveLength(1);
  });

  it('rejects writes inside an archived project', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const projectResponse = await call(admin.cookie, '/projects', {
      method: 'POST',
      body: JSON.stringify({ name: `Messages ${Date.now()}`, memberIds: [member.id] }),
    });
    expect(projectResponse.status).toBe(201);
    const project = await json(projectResponse, IdResponse);

    const channelsResponse = await call(member.cookie, `/channels?projectId=${project.id}`);
    expect(channelsResponse.status).toBe(200);
    const projectChannels = await json(channelsResponse, z.array(z.object({ id: z.string() })));
    const channelId = projectChannels[0]!.id;

    expect(
      (await call(admin.cookie, `/projects/${project.id}/archive`, { method: 'POST' })).status,
    ).toBe(204);

    const write = await call(member.cookie, `/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ clientMsgId: 'archived-project', body: 'nope' }),
    });
    expect(write.status).toBe(409);
    expect((await json(write, AppErrorShape)).error.code).toBe('project_archived');
    expect((await history(member, channelId)).items).toHaveLength(0);
  });

  it('keeps DMs invisible to admins while delivering dm.message activity', async () => {
    const first = await actor();
    const second = await actor();
    const admin = await actor('admin');

    const dmResponse = await call(first.cookie, '/dms', {
      method: 'POST',
      body: JSON.stringify({ userId: second.id }),
    });
    expect(dmResponse.status).toBe(200);
    const dm = await json(dmResponse, z.object({ id: z.string() }));

    const message = await send(first, dm.id, 'secret dm');
    expect((await history(second, dm.id)).items[0]?.body).toBe('secret dm');

    expect((await call(admin.cookie, `/channels/${dm.id}/messages`)).status).toBe(404);
    expect(
      (
        await call(admin.cookie, `/channels/${dm.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({ clientMsgId: 'dm-admin', body: 'nope' }),
        })
      ).status,
    ).toBe(404);
    expect((await call(admin.cookie, `/messages/${message.id}`, { method: 'DELETE' })).status).toBe(
      404,
    );

    await expect(
      db
        .select()
        .from(activityEvents)
        .where(and(eq(activityEvents.type, 'dm.message'), eq(activityEvents.entityId, message.id)))
        .get(),
    ).resolves.toMatchObject({ audience: 'user', audienceUserId: second.id });
  });
});

describe('history pagination', () => {
  it('pages before/after/around in ascending order without gaps or duplicates', async () => {
    const owner = await actor();
    const channelId = await createChannel(owner, 'Paging');
    const ids: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      ids.push((await send(owner, channelId, `message ${index}`)).id);
    }

    const latest = await history(owner, channelId, '?limit=4');
    expect(latest.items.map((item) => item.id)).toEqual(ids.slice(6));
    expect(latest.hasMoreBefore).toBe(true);
    expect(latest.hasMoreAfter).toBe(false);

    const older = await history(owner, channelId, `?before=${latest.items[0]!.id}&limit=4`);
    expect(older.items.map((item) => item.id)).toEqual(ids.slice(2, 6));
    expect(older.hasMoreBefore).toBe(true);
    expect(older.hasMoreAfter).toBe(true);

    const oldest = await history(owner, channelId, `?before=${older.items[0]!.id}&limit=4`);
    expect(oldest.items.map((item) => item.id)).toEqual(ids.slice(0, 2));
    expect(oldest.hasMoreBefore).toBe(false);

    const after = await history(owner, channelId, `?after=${ids[2]}&limit=3`);
    expect(after.items.map((item) => item.id)).toEqual(ids.slice(3, 6));
    expect(after.hasMoreBefore).toBe(true);
    expect(after.hasMoreAfter).toBe(true);

    const around = await history(owner, channelId, `?around=${ids[5]}&limit=5`);
    expect(around.items.map((item) => item.id)).toContain(ids[5]);
    expect(around.items.map((item) => item.id)).toEqual([...around.items.map((i) => i.id)].sort());
    expect(around.items.length).toBeLessThanOrEqual(5);

    const collected: string[] = [];
    let cursor: string = ids[0]!;
    for (;;) {
      const page = await history(owner, channelId, `?limit=3&after=${cursor}`);
      collected.push(...page.items.map((item) => item.id));
      if (!page.hasMoreAfter) break;
      cursor = page.items.at(-1)!.id;
    }
    expect(collected).toEqual(ids.slice(1));
  });

  it('rejects more than one anchor', async () => {
    const owner = await actor();
    const channelId = await createChannel(owner, 'Anchors');
    const response = await call(
      owner.cookie,
      `/channels/${channelId}/messages?before=01ARZ3NDEKTSV4RRFFQ69G5FAV&after=01ARZ3NDEKTSV4RRFFQ69G5FAW`,
    );
    expect(response.status).toBe(422);
  });
});

describe('edit, delete and reactions', () => {
  it('restricts edits to the author and deletes to the author or non-DM admin', async () => {
    const owner = await actor();
    const member = await actor();
    const admin = await actor('admin');
    const channelId = await createChannel(owner, 'Moderation');
    await join(member, channelId);
    await join(admin, channelId);
    const message = await send(owner, channelId, 'original body');

    for (const actorWithNoEdit of [member, admin]) {
      const response = await call(actorWithNoEdit.cookie, `/messages/${message.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ body: 'hijacked' }),
      });
      expect(response.status).toBe(403);
    }

    const edited = await call(owner.cookie, `/messages/${message.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ body: '  edited body  ' }),
    });
    expect(edited.status).toBe(200);
    const editedMessage = await json(edited, MessageDto);
    expect(editedMessage.body).toBe('edited body');
    expect(editedMessage.editedAt).not.toBeNull();

    expect(
      (await json(await call(member.cookie, `/channels/${channelId}/messages`), MessagePage))
        .items[0]?.body,
    ).toBe('edited body');

    expect(
      (await call(member.cookie, `/messages/${message.id}`, { method: 'DELETE' })).status,
    ).toBe(403);

    const deleted = await call(admin.cookie, `/messages/${message.id}`, { method: 'DELETE' });
    expect(deleted.status).toBe(204);

    const page = await history(member, channelId);
    expect(page.items[0]).toMatchObject({ id: message.id, body: '', deleted: true });
    expect(page.items[0]?.reactions).toEqual([]);

    const hits = await searchMessages(bindings, owner, 'edited body');
    expect(hits).toHaveLength(0);
  });

  it('treats reaction changes as idempotent and hides them after deletion', async () => {
    const owner = await actor();
    const member = await actor();
    const channelId = await createChannel(owner, 'Reactions');
    await join(member, channelId);
    const message = await send(owner, channelId, 'react to me');
    const path = `/messages/${message.id}/reactions/${encodeURIComponent('👍')}`;

    await expect(
      json(await call(member.cookie, path, { method: 'PUT' }), MessageReactionState),
    ).resolves.toMatchObject({
      messageId: message.id,
      reactions: [{ emoji: '👍', userIds: [member.id] }],
    });
    await expect(
      json(await call(member.cookie, path, { method: 'PUT' }), MessageReactionState),
    ).resolves.toMatchObject({ reactions: [{ emoji: '👍', userIds: [member.id] }] });
    await expect(
      json(await call(owner.cookie, path, { method: 'PUT' }), MessageReactionState),
    ).resolves.toMatchObject({ reactions: [{ emoji: '👍', userIds: [member.id, owner.id] }] });

    await call(member.cookie, path, { method: 'DELETE' });
    await expect(
      json(await call(member.cookie, path, { method: 'DELETE' }), MessageReactionState),
    ).resolves.toMatchObject({ reactions: [{ emoji: '👍', userIds: [owner.id] }] });

    expect((await call(owner.cookie, `/messages/${message.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await call(member.cookie, path, { method: 'PUT' })).status).toBe(404);
  });
});

describe('WebSocket message frames', () => {
  it('acks and broadcasts send, edit, delete and reaction.set', async () => {
    const owner = await actor();
    const member = await actor();
    const channelId = await createChannel(owner, 'Sockets');
    await join(member, channelId);
    const ownerClient = await connect(owner);
    const memberClient = await connect(member);

    wsMessage(ownerClient, 'send-1', channelId, 'ws-client-1', 'socket hello');
    const sendAck = await ownerClient.waitFor('ack', {
      predicate: (frame) => frame.id === 'send-1',
    });
    expect(sendAck.ok).toBe(true);
    const created = MessageDto.parse(sendAck.data);
    await memberClient.waitFor('message.created', {
      predicate: (frame) => frame.message.id === created.id,
    });

    const memberEdit = async () => {
      memberClient.send({
        t: 'message.edit',
        id: 'edit-1',
        messageId: created.id,
        body: 'hijack',
      });
      return memberClient.waitFor('ack', { predicate: (frame) => frame.id === 'edit-1' });
    };
    expect((await memberEdit()).ok).toBe(false);

    ownerClient.send({
      t: 'message.edit',
      id: 'edit-2',
      messageId: created.id,
      body: 'socket edited',
    });
    const editAck = await ownerClient.waitFor('ack', {
      predicate: (frame) => frame.id === 'edit-2',
    });
    expect(editAck.ok).toBe(true);
    expect(MessageDto.parse(editAck.data).body).toBe('socket edited');
    await memberClient.waitFor('message.updated', {
      predicate: (frame) =>
        frame.message.id === created.id && frame.message.body === 'socket edited',
    });

    memberClient.send({
      t: 'reaction.set',
      id: 'react-1',
      messageId: created.id,
      emoji: '🎉',
      on: true,
    });
    const reactionAck = await memberClient.waitFor('ack', {
      predicate: (frame) => frame.id === 'react-1',
    });
    expect(reactionAck.ok).toBe(true);
    await ownerClient.waitFor('reaction.updated', {
      predicate: (frame) => frame.messageId === created.id,
    });

    ownerClient.send({ t: 'message.delete', id: 'delete-1', messageId: created.id });
    const deleteAck = await ownerClient.waitFor('ack', {
      predicate: (frame) => frame.id === 'delete-1',
    });
    expect(deleteAck.ok).toBe(true);
    await memberClient.waitFor('message.updated', {
      predicate: (frame) => frame.message.id === created.id && frame.message.deleted,
    });
  });

  it('returns an error ack and broadcasts nothing when the D1 write fails', async () => {
    const owner = await actor();
    const other = await actor();
    const channelId = await createChannel(owner, 'Failures');
    await join(other, channelId);
    const ownerClient = await connect(owner);
    const otherClient = await connect(other);

    await bindings.DB.prepare(
      `create trigger messages_fail_test before insert on messages
       begin select raise(abort, 'injected failure'); end`,
    ).run();
    try {
      wsMessage(ownerClient, 'fail-1', channelId, 'fail-client', 'will fail');
      const ack = await ownerClient.waitFor('ack', { predicate: (frame) => frame.id === 'fail-1' });
      expect(ack.ok).toBe(false);
      expect(ack.error?.code).toBe('internal');

      await expect(otherClient.waitFor('message.created', { timeoutMs: 250 })).rejects.toThrow(
        /Timed out/,
      );
      expect(
        await db.select().from(messages).where(eq(messages.channelId, channelId)),
      ).toHaveLength(0);
    } finally {
      await bindings.DB.prepare('drop trigger messages_fail_test').run();
    }
  });

  it('enforces 10 messages per 10 seconds per user', async () => {
    const owner = await actor();
    const channelId = await createChannel(owner, 'Limit');

    for (let index = 0; index < 10; index += 1) {
      const response = await call(owner.cookie, `/channels/${channelId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ clientMsgId: `limit-${index}`, body: `message ${index}` }),
      });
      expect(response.status).toBe(201);
    }

    await forceRateLimit(owner);
    const limited = await call(owner.cookie, `/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ clientMsgId: 'limit-10', body: 'one too many' }),
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });

  it('applies the same message limit to WebSocket sends', async () => {
    const owner = await actor();
    const channelId = await createChannel(owner, 'Socket limit');
    const client = await connect(owner);

    for (let index = 0; index < 10; index += 1) {
      wsMessage(client, `socket-limit-${index}`, channelId, `socket-limit-${index}`, `m ${index}`);
    }
    for (let index = 0; index < 10; index += 1) {
      const ack = await client.waitFor('ack', {
        predicate: (frame) => frame.id === `socket-limit-${index}`,
      });
      expect(ack.ok).toBe(true);
    }

    await forceRateLimit(owner);
    wsMessage(client, 'socket-limit-10', channelId, 'socket-limit-10', 'm 10');
    const limited = await client.waitFor('ack', {
      predicate: (frame) => frame.id === 'socket-limit-10',
    });
    expect(limited.ok).toBe(false);
    expect(limited.error?.code).toBe('rate_limited');
  });

  it('orders 50 rapid sends from two clients identically for everyone', async () => {
    const owner = await actor();
    const member = await actor();
    const channelId = await createChannel(owner, 'Ordering');
    await join(member, channelId);
    const ownerClient = await connect(owner);
    const memberClient = await connect(member);

    const order: string[] = [];
    for (let index = 0; index < 50; index += 1) {
      const sender = index % 2 === 0 ? owner : member;
      const client = index % 2 === 0 ? ownerClient : memberClient;
      const requestId = `rapid-${index}`;
      await clearRateLimit(sender);
      wsMessage(client, requestId, channelId, `rapid-client-${index}`, `rapid ${index}`);
      const ack = await client.waitFor('ack', { predicate: (frame) => frame.id === requestId });
      expect(ack.ok).toBe(true);
      const message = MessageDto.parse(ack.data);
      order.push(message.id);

      const onOwner = await ownerClient.waitFor('message.created', {
        predicate: (frame) => frame.message.id === message.id,
      });
      const onMember = await memberClient.waitFor('message.created', {
        predicate: (frame) => frame.message.id === message.id,
      });
      expect(onOwner.message.id).toBe(onMember.message.id);
      await clearRateLimit(sender);
    }

    expect(order).toEqual([...order].sort());
    const page = await history(owner, channelId, '?limit=100');
    expect(page.items.map((item) => item.id)).toEqual(order);
  });
});

describe('message search', () => {
  it('filters by channel membership and drops soft-deleted messages', async () => {
    const owner = await actor();
    const member = await actor();
    const outsider = await actor();
    const channelId = await createChannel(owner, 'Searchable');
    await join(member, channelId);
    const message = await send(owner, channelId, 'the unique quokka report');

    const ownerHits = await searchMessages(bindings, owner, 'quokka');
    expect(ownerHits.map((hit) => hit.id)).toContain(message.id);
    expect((await searchMessages(bindings, member, 'quokka')).map((hit) => hit.id)).toContain(
      message.id,
    );
    expect(await searchMessages(bindings, outsider, 'quokka')).toEqual([]);

    expect((await call(owner.cookie, `/messages/${message.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect(await searchMessages(bindings, owner, 'quokka')).toEqual([]);
  });
});
