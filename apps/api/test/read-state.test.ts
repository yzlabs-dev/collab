import { createIdGenerator, type MessageDto } from '@collab/shared';
import { env, runInDurableObject } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { channelMembers, channels, messages, notifications, type UserRow } from '../src/db/schema';
import type { Env } from '../src/env';
import { PRESENCE_ACTIVE_WINDOW_MS } from '../src/do/UserDO';
import { createSession } from '../src/services/sessions';
import { unreadCountsForUser } from '../src/services/readState';
import { makeUser } from './factories/users';
import { connectWebSocket, type TestWebSocketClient, WS_TEST_ORIGIN } from './helpers/ws';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const origin = WS_TEST_ORIGIN;
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;
const ids = createIdGenerator();
const clients: TestWebSocketClient[] = [];

afterEach(() => {
  for (const client of clients.splice(0)) {
    try {
      client.close();
    } catch {
      // Already closed by the server.
    }
  }
});

let run = 0;

interface Actor {
  user: UserRow;
  cookie: string;
  sessionId: string;
}

async function actor(name: string): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `read-${Date.now()}-${run}@example.com`,
    name,
  });
  const { token, session } = await createSession(db, user, new Request(origin));
  return { user, cookie: `session=${token}`, sessionId: session.id };
}

async function call(actor: Actor, path: string, init: RequestInit = {}): Promise<Response> {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        'x-requested-with': 'collab',
        cookie: actor.cookie,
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
  const response = await call(actor, `/channels/${channelId}/join`, { method: 'POST' });
  expect(response.status).toBe(200);
}

async function post(actor: Actor, channelId: string, body: string): Promise<MessageDto> {
  const response = await call(actor, `/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ clientMsgId: ids.ulid(), body }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as MessageDto;
}

async function connect(actor: Actor): Promise<TestWebSocketClient> {
  const client = await connectWebSocket({ cookie: actor.cookie });
  clients.push(client);
  await client.waitFor('ready');
  return client;
}

function userStub(userId: string) {
  return bindings.USER_DO.get(bindings.USER_DO.idFromName(userId));
}

describe('unread and mention counts', () => {
  it('recomputes from D1, ignores deleted and own messages, and caps nothing at the API', async () => {
    const owner = await actor('Owner');
    const member = await actor('Member');
    const channelId = await createChannel(owner, 'counts');
    await join(member, channelId);

    await post(owner, channelId, 'one');
    const mentioned = await post(owner, channelId, `hi <@user:${member.user.id}>`);
    const all = await post(owner, channelId, 'everyone <@all>');
    await post(member, channelId, 'my own message');
    const deleted = await post(owner, channelId, 'to be deleted');
    const deletion = await call(owner, `/messages/${deleted.id}`, { method: 'DELETE' });
    expect(deletion.status).toBe(204);

    const list = await call(member, '/channels');
    expect(list.status).toBe(200);
    const channel = (
      (await list.json()) as { id: string; unreadCount: number; mentionCount: number }[]
    ).find((item) => item.id === channelId);
    expect(channel).toMatchObject({ unreadCount: 3, mentionCount: 2 });

    const direct = await unreadCountsForUser(bindings, member.user.id, [channelId]);
    expect(direct.get(channelId)).toEqual({ unreadCount: 3, mentionCount: 2 });

    const read = await call(member, `/channels/${channelId}/read`, {
      method: 'POST',
      body: JSON.stringify({ messageId: mentioned.id }),
    });
    expect(read.status).toBe(204);

    const afterRead = await unreadCountsForUser(bindings, member.user.id, [channelId]);
    expect(afterRead.get(channelId)).toEqual({ unreadCount: 1, mentionCount: 1 });
    expect(all.id > mentioned.id).toBe(true);
  });

  it('never moves the pointer backwards and rejects messages from another channel', async () => {
    const owner = await actor('Owner');
    const member = await actor('Member');
    const channelId = await createChannel(owner, 'monotonic');
    await join(member, channelId);
    const first = await post(owner, channelId, 'first');
    const second = await post(owner, channelId, 'second');

    const advance = await call(member, `/channels/${channelId}/read`, {
      method: 'POST',
      body: JSON.stringify({ messageId: second.id }),
    });
    expect(advance.status).toBe(204);

    const backwards = await call(member, `/channels/${channelId}/read`, {
      method: 'POST',
      body: JSON.stringify({ messageId: first.id }),
    });
    expect(backwards.status).toBe(204);
    const stored = await db
      .select({ lastReadMessageId: channelMembers.lastReadMessageId })
      .from(channelMembers)
      .where(
        and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, member.user.id)),
      )
      .get();
    expect(stored?.lastReadMessageId).toBe(second.id);

    const otherChannel = await createChannel(owner, 'other');
    const foreign = await post(owner, otherChannel, 'elsewhere');
    const rejected = await call(member, `/channels/${channelId}/read`, {
      method: 'POST',
      body: JSON.stringify({ messageId: foreign.id }),
    });
    expect(rejected.status).toBe(404);
  });

  it('marks related mention notifications read through the same path', async () => {
    const owner = await actor('Owner');
    const member = await actor('Member');
    const channelId = await createChannel(owner, 'notifications');
    await join(member, channelId);
    const message = await post(owner, channelId, 'ping');

    const notificationId = ids.ulid();
    await db.insert(notifications).values({
      id: notificationId,
      userId: member.user.id,
      type: 'mention',
      critical: false,
      entityType: 'message',
      entityId: message.id,
      actorId: owner.user.id,
      title: 'You were mentioned',
      body: 'ping',
      url: `/chat/${channelId}`,
      createdAt: Date.now(),
      readAt: null,
    });

    const response = await call(member, `/channels/${channelId}/read`, {
      method: 'POST',
      body: JSON.stringify({ messageId: message.id }),
    });
    expect(response.status).toBe(204);
    const row = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notificationId))
      .get();
    expect(row?.readAt).not.toBeNull();
  });
});

describe('typing over multiple clients', () => {
  it('relays only to other members and ignores non-members and the sender', async () => {
    const owner = await actor('Owner');
    const member = await actor('Member');
    const outsider = await actor('Outsider');
    const channelId = await createChannel(owner, 'typing');
    await join(member, channelId);

    const ownerClient = await connect(owner);
    const memberClient = await connect(member);
    const outsiderClient = await connect(outsider);

    memberClient.send({ t: 'typing', channelId, state: 'start' });
    const start = await ownerClient.waitFor('typing', {
      predicate: (frame) => frame.channelId === channelId && frame.userId === member.user.id,
    });
    expect(start.state).toBe('start');
    expect(
      memberClient.received.filter(
        (frame) => frame.t === 'typing' && frame.userId === member.user.id,
      ),
    ).toEqual([]);

    memberClient.send({ t: 'typing', channelId, state: 'stop' });
    await ownerClient.waitFor('typing', {
      predicate: (frame) =>
        frame.channelId === channelId && frame.userId === member.user.id && frame.state === 'stop',
    });

    outsiderClient.send({ t: 'typing', channelId, state: 'start' });
    await expect(
      ownerClient.waitFor('typing', {
        timeoutMs: 200,
        predicate: (frame) => frame.userId === outsider.user.id,
      }),
    ).rejects.toThrow(/Timed out/);

    const rows = await db.select().from(messages).where(eq(messages.channelId, channelId));
    expect(rows).toHaveLength(0);
  });

  it('advances once across concurrent devices and broadcasts receipts', async () => {
    const owner = await actor('Owner');
    const secondSession = await createSession(db, owner.user, new Request(origin));
    const member = await actor('Member');
    const channelId = await createChannel(owner, 'receipts');
    await join(member, channelId);
    const first = await post(owner, channelId, 'first');
    const second = await post(owner, channelId, 'second');

    const deviceOne = await connect(owner);
    const deviceTwo = await connectWebSocket({ cookie: `session=${secondSession.token}` });
    clients.push(deviceTwo);
    await deviceTwo.waitFor('ready');
    const memberClient = await connect(member);

    // Both devices race to mark read; the pointer must end at the newest id.
    deviceOne.send({ t: 'read', channelId, messageId: second.id });
    deviceTwo.send({ t: 'read', channelId, messageId: first.id });

    const receipt = await memberClient.waitFor('read.updated', {
      predicate: (frame) => frame.channelId === channelId && frame.userId === owner.user.id,
    });
    expect(receipt.messageId).toBe(second.id);
    await deviceTwo.waitFor('read.updated', {
      predicate: (frame) => frame.userId === owner.user.id && frame.messageId === second.id,
    });

    const unread = await deviceTwo.waitFor('unread.updated', {
      predicate: (frame) => frame.channelId === channelId,
    });
    expect(unread).toMatchObject({ unreadCount: 0, mentionCount: 0 });

    const stored = await db
      .select({ lastReadMessageId: channelMembers.lastReadMessageId })
      .from(channelMembers)
      .where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, owner.user.id)))
      .get();
    expect(stored?.lastReadMessageId).toBe(second.id);
  });
});

describe('presence with three users', () => {
  it('snapshots, fans out and follows the 60 s active window', async () => {
    const first = await actor('First');
    const second = await actor('Second');
    const third = await actor('Third');

    const firstClient = await connect(first);
    const secondClient = await connect(second);
    const thirdClient = await connect(third);

    const ready = thirdClient.received.find((frame) => frame.t === 'ready');
    expect(ready?.presence).toEqual(
      expect.arrayContaining([
        { userId: first.user.id, state: 'active' },
        { userId: second.user.id, state: 'active' },
        { userId: third.user.id, state: 'active' },
      ]),
    );
    await firstClient.waitFor('presence.updated', {
      predicate: (frame) => frame.userId === third.user.id && frame.state === 'active',
    });

    secondClient.send({ t: 'presence.set', state: 'idle' });
    await firstClient.waitFor('presence.updated', {
      predicate: (frame) => frame.userId === second.user.id && frame.state === 'idle',
    });
    await expect(userStub(second.user.id).getPresence()).resolves.toBe('idle');

    secondClient.send({ t: 'presence.set', state: 'active' });
    await firstClient.waitFor('presence.updated', {
      predicate: (frame) => frame.userId === second.user.id && frame.state === 'active',
    });

    // Age the socket past the active window, then let the alarm recompute.
    await runInDurableObject(userStub(second.user.id), async (instance, state) => {
      for (const socket of state.getWebSockets()) {
        const attachment = socket.deserializeAttachment() as {
          state: 'active' | 'idle';
          lastActiveAt: number;
        };
        attachment.lastActiveAt = Date.now() - PRESENCE_ACTIVE_WINDOW_MS - 1_000;
        socket.serializeAttachment(attachment);
      }
      await instance.alarm();
    });
    await expect(userStub(second.user.id).getPresence()).resolves.toBe('idle');
    await firstClient.waitFor('presence.updated', {
      predicate: (frame) => frame.userId === second.user.id && frame.state === 'idle',
    });

    secondClient.close(1000, 'bye');
    await secondClient.waitForClose();
    await firstClient.waitFor('presence.updated', {
      predicate: (frame) => frame.userId === second.user.id && frame.state === 'offline',
    });
    await expect(userStub(second.user.id).getPresence()).resolves.toBe('offline');
  });
});

describe('channel DTO members', () => {
  it('includes each member last read pointer for seen-by and dividers', async () => {
    const owner = await actor('Owner');
    const member = await actor('Member');
    const channelId = await createChannel(owner, 'pointers');
    await join(member, channelId);
    const message = await post(owner, channelId, 'read me');
    await call(member, `/channels/${channelId}/read`, {
      method: 'POST',
      body: JSON.stringify({ messageId: message.id }),
    });

    const response = await call(owner, `/channels/${channelId}`);
    expect(response.status).toBe(200);
    const channel = (await response.json()) as {
      members: { userId: string; lastReadMessageId: string | null }[];
    };
    const row = channel.members.find((entry) => entry.userId === member.user.id);
    expect(row?.lastReadMessageId).toBe(message.id);
    const ownerRow = channel.members.find((entry) => entry.userId === owner.user.id);
    expect(ownerRow?.lastReadMessageId).toBeNull();
    expect(await db.select().from(channels).where(eq(channels.id, channelId)).get()).toBeTruthy();
  });
});
