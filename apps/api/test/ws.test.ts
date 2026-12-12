import { AppErrorShape, WS_CLOSE_CODES } from '@collab/shared';
import { SELF, env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { channelMembers } from '../src/db/schema';
import type { Env } from '../src/env';
import type { UserSocketAttachment } from '../src/do/UserDO';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';
import { connectWebSocket, type TestWebSocketClient, WS_TEST_ORIGIN } from './helpers/ws';
import { z } from 'zod';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const CSRF = { 'x-requested-with': 'collab', origin: WS_TEST_ORIGIN };
const wsPath = `${WS_TEST_ORIGIN}/api/v1/ws`;
const IdResponse = z.object({ id: z.string() });
const ChannelIdList = z.array(z.object({ id: z.string() }));

async function json<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  return schema.parse(await response.json());
}

interface Actor {
  id: string;
  cookie: string;
  sessionId: string;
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

async function actor(role: 'admin' | 'member' = 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `ws-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token, session } = await createSession(db, user, new Request(WS_TEST_ORIGIN));
  return { id: user.id, cookie: `session=${token}`, sessionId: session.id };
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
    bindings,
    {
      waitUntil: () => {},
      passThroughOnException: () => {},
    } as unknown as ExecutionContext,
  );
}

async function connect(cookie: string): Promise<TestWebSocketClient> {
  const client = await connectWebSocket({ cookie });
  clients.push(client);
  return client;
}

async function createChannel(owner: Actor, name: string): Promise<string> {
  const response = await call(owner.cookie, '/channels', {
    method: 'POST',
    body: JSON.stringify({ kind: 'workspace', name: `${name} ${Date.now()} ${run}` }),
  });
  expect(response.status).toBe(201);
  return (await json(response, IdResponse)).id;
}

function userStub(userId: string) {
  return bindings.USER_DO.get(bindings.USER_DO.idFromName(userId));
}

function channelStub(channelId: string) {
  return bindings.CHANNEL_DO.get(bindings.CHANNEL_DO.idFromName(channelId));
}

describe('GET /ws handshake', () => {
  it('refuses unauthenticated upgrades', async () => {
    const response = await SELF.fetch(wsPath, { headers: { upgrade: 'websocket' } });
    expect(response.status).toBe(401);
    expect((await json(response, AppErrorShape)).error.code).toBe('unauthorized');
  });

  it('refuses a mismatched Origin with 403 and close code 4003', async () => {
    const member = await actor();
    const response = await SELF.fetch(wsPath, {
      headers: { upgrade: 'websocket', origin: 'https://evil.example', cookie: member.cookie },
    });
    expect(response.status).toBe(403);
    expect(response.headers.get('x-ws-close-code')).toBe('4003');
    expect((await json(response, AppErrorShape)).error.code).toBe('forbidden');
  });

  it('rejects a plain GET that is not an upgrade', async () => {
    const member = await actor();
    const response = await call(member.cookie, '/ws');
    expect(response.status).toBe(400);
  });

  it('sends ready with a presence snapshot and answers ping', async () => {
    const member = await actor();
    const client = await connect(member.cookie);

    const ready = await client.waitFor('ready');
    expect(ready.userId).toBe(member.id);
    expect(ready.presence).toContainEqual({ userId: member.id, state: 'active' });

    client.send({ t: 'ping' });
    await client.waitFor('pong');
  });
});

describe('presence', () => {
  it('fans presence transitions out to the other user', async () => {
    const first = await actor();
    const second = await actor();
    const firstClient = await connect(first.cookie);
    await firstClient.waitFor('ready');

    const secondClient = await connect(second.cookie);
    const secondReady = await secondClient.waitFor('ready');
    expect(secondReady.presence).toContainEqual({ userId: first.id, state: 'active' });

    const update = await firstClient.waitFor('presence.updated', {
      predicate: (frame) => frame.userId === second.id,
    });
    expect(update.state).toBe('active');

    secondClient.send({ t: 'presence.set', state: 'idle' });
    const idle = await firstClient.waitFor('presence.updated', {
      predicate: (frame) => frame.userId === second.id && frame.state === 'idle',
    });
    expect(idle.state).toBe('idle');

    secondClient.send({ t: 'presence.set', state: 'active' });
    await firstClient.waitFor('presence.updated', {
      predicate: (frame) => frame.userId === second.id && frame.state === 'active',
    });
  });

  it('reports offline when the last socket closes', async () => {
    const member = await actor();
    const client = await connect(member.cookie);
    await client.waitFor('ready');

    client.close(1000, 'bye');
    await client.waitForClose();
    expect(await userStub(member.id).getPresence()).toBe('offline');
  });
});

describe('multi-device delivery', () => {
  it('delivers frames to both devices of one user', async () => {
    const owner = await actor();
    const otherSession = await createSession(db, { id: owner.id }, new Request(WS_TEST_ORIGIN));
    const first = await connect(owner.cookie);
    const second = await connect(`session=${otherSession.token}`);
    await first.waitFor('ready');
    await second.waitFor('ready');

    const delivered = await userStub(owner.id).send({ t: 'pong' });
    expect(delivered).toBe(2);
    await first.waitFor('pong');
    await second.waitFor('pong');

    await expect(userStub(owner.id).hasActiveClient()).resolves.toBe(true);
  });
});

describe('session revocation', () => {
  it('closes only the revoked session with 4001 after session.revoked', async () => {
    const owner = await actor();
    const secondSession = await createSession(db, { id: owner.id }, new Request(WS_TEST_ORIGIN));
    const revoked = await connect(owner.cookie);
    const kept = await connect(`session=${secondSession.token}`);
    await revoked.waitFor('ready');
    await kept.waitFor('ready');

    const response = await call(
      `session=${secondSession.token}`,
      `/me/sessions/${owner.sessionId}`,
      {
        method: 'DELETE',
      },
    );
    expect(response.status).toBe(204);

    await revoked.waitFor('session.revoked');
    await expect(revoked.waitForClose()).resolves.toMatchObject({
      code: WS_CLOSE_CODES.sessionRevoked,
    });

    await expect(kept.waitFor('session.revoked', { timeoutMs: 150 })).rejects.toThrow(/Timed out/);
    kept.send({ t: 'ping' });
    await kept.waitFor('pong');
    await expect(userStub(owner.id).hasActiveClient()).resolves.toBe(true);
  });

  it('closes every socket when an admin disables the user', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const client = await connect(member.cookie);
    await client.waitFor('ready');

    const response = await call(admin.cookie, `/admin/users/${member.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'disabled' }),
    });
    expect(response.status).toBe(200);

    await client.waitFor('session.revoked');
    await expect(client.waitForClose()).resolves.toMatchObject({
      code: WS_CLOSE_CODES.sessionRevoked,
    });
  });
});

describe('hibernation', () => {
  it('keeps the socket attachment and delivery across DO eviction', async () => {
    const member = await actor();
    const client = await connect(member.cookie);
    await client.waitFor('ready');

    const stub = userStub(member.id);
    const before = await runInDurableObject(stub, (_instance, state) => {
      const sockets = state.getWebSockets();
      return {
        count: sockets.length,
        attachment: sockets[0]?.deserializeAttachment() as UserSocketAttachment | undefined,
      };
    });
    expect(before.count).toBe(1);
    expect(before.attachment).toMatchObject({
      sessionId: member.sessionId,
      state: 'active',
    });

    await evictDurableObject(stub);

    const after = await runInDurableObject(stub, (_instance, state) => {
      const sockets = state.getWebSockets();
      return {
        count: sockets.length,
        attachment: sockets[0]?.deserializeAttachment() as UserSocketAttachment | undefined,
      };
    });
    expect(after.count).toBe(1);
    expect(after.attachment?.connId).toBe(before.attachment?.connId);
    expect(after.attachment?.sessionId).toBe(member.sessionId);

    await stub.send({ t: 'pong' });
    await client.waitFor('pong');
  });
});

describe('frame validation', () => {
  async function malformed(payload: string): Promise<TestWebSocketClient> {
    const member = await actor();
    const client = await connect(member.cookie);
    await client.waitFor('ready');
    client.sendRaw(payload);
    return client;
  }

  it('closes 4002 on invalid JSON', async () => {
    const client = await malformed('{not json');
    const error = await client.waitFor('error');
    expect(error.code).toBe('validation_failed');
    await expect(client.waitForClose()).resolves.toMatchObject({
      code: WS_CLOSE_CODES.protocolViolation,
    });
  });

  it('closes 4002 on an unknown frame type', async () => {
    const client = await malformed(JSON.stringify({ t: 'unknown.frame' }));
    await client.waitFor('error');
    await expect(client.waitForClose()).resolves.toMatchObject({
      code: WS_CLOSE_CODES.protocolViolation,
    });
  });

  it('closes 4002 on a schema violation', async () => {
    const client = await malformed(JSON.stringify({ t: 'message.send', id: '1' }));
    const error = await client.waitFor('error');
    expect(error.code).toBe('validation_failed');
    await expect(client.waitForClose()).resolves.toMatchObject({
      code: WS_CLOSE_CODES.protocolViolation,
    });
  });

  it('closes 4002 on a frame over 64 KB', async () => {
    const client = await malformed('x'.repeat(70_000));
    const error = await client.waitFor('error');
    expect(error.code).toBe('payload_too_large');
    await expect(client.waitForClose()).resolves.toMatchObject({
      code: WS_CLOSE_CODES.protocolViolation,
    });
  });

  it('validates and acknowledges known frames with not_implemented', async () => {
    const member = await actor();
    const channelId = await createChannel(member, 'ws stub');
    const client = await connect(member.cookie);
    await client.waitFor('ready');

    client.send({
      t: 'message.send',
      id: 'req-1',
      channelId,
      clientMsgId: 'client-1',
      body: 'hello',
    });
    const ack = await client.waitFor('ack', { predicate: (frame) => frame.id === 'req-1' });
    expect(ack.ok).toBe(false);
    expect(ack.error?.code).toBe('not_implemented');
  });
});

describe('channel membership', () => {
  it('broadcasts to members and honors exceptUserId', async () => {
    const owner = await actor();
    const member = await actor();
    const channelId = await createChannel(owner, 'broadcast');
    expect(
      (await call(member.cookie, `/channels/${channelId}/join`, { method: 'POST' })).status,
    ).toBe(200);

    const ownerClient = await connect(owner.cookie);
    const memberClient = await connect(member.cookie);
    await ownerClient.waitFor('ready');
    await memberClient.waitFor('ready');

    const delivered = await channelStub(channelId).broadcast({ t: 'pong' });
    expect(delivered).toBe(2);
    await ownerClient.waitFor('pong');
    await memberClient.waitFor('pong');

    await channelStub(channelId).broadcast({ t: 'pong' }, { exceptUserId: owner.id });
    await memberClient.waitFor('pong');
    await expect(ownerClient.waitFor('pong', { timeoutMs: 150 })).rejects.toThrow(/Timed out/);
  });

  it('delivers channel.removed and invalidates the member cache when a user leaves', async () => {
    const owner = await actor();
    const member = await actor();
    const channelId = await createChannel(owner, 'leaving');
    expect(
      (await call(member.cookie, `/channels/${channelId}/join`, { method: 'POST' })).status,
    ).toBe(200);
    const client = await connect(member.cookie);
    await client.waitFor('ready');

    const stub = channelStub(channelId);
    expect(await stub.getMembers()).toContain(member.id);
    expect(await stub.getMembers()).toContain(member.id);

    expect(
      (await call(member.cookie, `/channels/${channelId}/leave`, { method: 'POST' })).status,
    ).toBe(204);

    const removed = await client.waitFor('channel.removed');
    expect(removed.channelId).toBe(channelId);
    expect(await stub.getMembers()).not.toContain(member.id);

    await stub.evict(member.id);
    await client.waitFor('channel.removed');
    expect(await stub.getMembers()).not.toContain(member.id);
  });

  it('notifies a user removed from a project about its channels', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const response = await call(admin.cookie, '/projects', {
      method: 'POST',
      body: JSON.stringify({ name: `WS project ${Date.now()} ${run}`, memberIds: [member.id] }),
    });
    expect(response.status).toBe(201);
    const project = await json(response, IdResponse);

    const channels = await call(member.cookie, `/channels?projectId=${project.id}`);
    expect(channels.status).toBe(200);
    const projectChannels = await json(channels, ChannelIdList);
    expect(projectChannels.length).toBeGreaterThan(0);

    const client = await connect(member.cookie);
    await client.waitFor('ready');

    const removal = await call(admin.cookie, `/projects/${project.id}/members/${member.id}`, {
      method: 'DELETE',
    });
    expect(removal.status).toBe(204);

    const removed = await client.waitFor('channel.removed');
    expect(projectChannels.map((channel) => channel.id)).toContain(removed.channelId);
    const remaining = await db
      .select({ channelId: channelMembers.channelId })
      .from(channelMembers)
      .where(eq(channelMembers.userId, member.id));
    expect(remaining.map((row) => row.channelId)).not.toContain(removed.channelId);
  });
});

describe('protocol close codes', () => {
  it('exposes 4001, 4002 and 4003 constants', () => {
    const codes: number[] = [
      WS_CLOSE_CODES.sessionRevoked,
      WS_CLOSE_CODES.protocolViolation,
      WS_CLOSE_CODES.originRejected,
    ];
    expect(codes).toEqual([4001, 4002, 4003]);
  });
});
