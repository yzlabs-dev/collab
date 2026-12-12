import {
  CommandResultSchema,
  MessagePage,
  commands,
  createIdGenerator,
  type CommandDefinition,
  type CommandResult,
  type MessageDto,
  type TaskDto,
} from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { tasks } from '../src/db/schema';
import type { Env } from '../src/env';
import {
  commandHandlers,
  createCommandExecutor,
  type CommandHandler,
} from '../src/services/commands';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';
import { connectWebSocket, type TestWebSocketClient, WS_TEST_ORIGIN } from './helpers/ws';

const bindings = {
  ...(env as unknown as Env),
  RATE_LIMIT_BYPASS: 'false',
  Q_EVENTS: { sendBatch: async () => {} },
} as unknown as Env;
const db = createDb(bindings.DB);
const CSRF = { 'x-requested-with': 'collab', origin: WS_TEST_ORIGIN };
const ids = createIdGenerator();
const clients: TestWebSocketClient[] = [];
const IdResponse = z.object({ id: z.string() });
const ChannelListResponse = z.array(z.object({ id: z.string(), kind: z.string() }));

interface TestActor {
  id: string;
  role: 'admin' | 'member';
  cookie: string;
  timezone: string;
}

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

async function actor(role: 'admin' | 'member' = 'member', timezone = 'UTC'): Promise<TestActor> {
  run += 1;
  const user = await makeUser(db, {
    email: `commands-${role}-${Date.now()}-${run}@example.com`,
    role,
    timezone,
  });
  const { token } = await createSession(db, user, new Request(WS_TEST_ORIGIN));
  return { id: user.id, role, cookie: `session=${token}`, timezone };
}

async function call(actor: TestActor, path: string, init: RequestInit = {}): Promise<Response> {
  return app.fetch(
    new Request(`${WS_TEST_ORIGIN}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...CSRF,
        cookie: actor.cookie,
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

async function resetRateLimit(userId: string): Promise<void> {
  const windowStart = Math.floor(Date.now() / 10_000) * 10_000;
  await bindings.KV.delete(`rate-limit:messages:user:${userId}:${windowStart}`);
}

async function runCommand(
  actor: TestActor,
  channelId: string,
  name: string,
  rawArgs: string,
  clientMsgId = `command-${ids.ulid()}`,
): Promise<CommandResult> {
  await resetRateLimit(actor.id);
  const response = await call(actor, `/channels/${channelId}/commands/${name}`, {
    method: 'POST',
    body: JSON.stringify({ rawArgs, clientMsgId }),
  });
  expect(response.status).toBe(200);
  return CommandResultSchema.parse(await response.json());
}

async function history(actor: TestActor, channelId: string): Promise<MessagePage> {
  const response = await call(actor, `/channels/${channelId}/messages?limit=100`);
  expect(response.status).toBe(200);
  return MessagePage.parse(await response.json());
}

async function createProject(
  admin: TestActor,
  members: TestActor[],
): Promise<{
  projectId: string;
  channelId: string;
}> {
  run += 1;
  const response = await call(admin, '/projects', {
    method: 'POST',
    body: JSON.stringify({
      name: `Commands ${Date.now()} ${run}`,
      description: '',
      memberIds: members.map((member) => member.id),
    }),
  });
  expect(response.status).toBe(201);
  const project = IdResponse.parse(await response.json());
  const viewer = members[0] ?? admin;
  const channels = ChannelListResponse.parse(
    await (await call(viewer, `/channels?projectId=${project.id}`)).json(),
  );
  const channel = channels.find((entry) => entry.kind === 'project');
  expect(channel).toBeDefined();
  return { projectId: project.id, channelId: channel!.id };
}

async function createWorkspace(owner: TestActor): Promise<string> {
  run += 1;
  const response = await call(owner, '/channels', {
    method: 'POST',
    body: JSON.stringify({ kind: 'workspace', name: `Commands ${Date.now()} ${run}` }),
  });
  expect(response.status).toBe(201);
  return IdResponse.parse(await response.json()).id;
}

async function createTask(author: TestActor, body: Record<string, unknown>): Promise<TaskDto> {
  const response = await call(author, '/tasks', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as TaskDto;
}

async function createSideChat(
  author: TestActor,
  parentType: 'task' | 'milestone' | 'document',
  parentId: string,
): Promise<string> {
  const response = await call(author, '/side-chats', {
    method: 'POST',
    body: JSON.stringify({ parentType, parentId }),
  });
  expect(response.status).toBe(201);
  return IdResponse.parse(await response.json()).id;
}

function expectSystemMessage(result: CommandResult): MessageDto {
  expect(result.kind).toBe('message');
  if (result.kind !== 'message') throw new Error('Expected a posted message');
  expect(result.message.kind).toBe('system');
  expect(result.message.body).toMatch(/^created <@task:[0-9A-Z]{26}>$/);
  return result.message;
}

describe('slash commands', () => {
  it('creates a public project task with an assignee and posts a system message', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const assignee = await actor();
    const { projectId, channelId } = await createProject(admin, [member, assignee]);

    const result = await runCommand(
      member,
      channelId,
      'task',
      `Fix login bug <@user:${assignee.id}> due:2026-12-24 p:high`,
    );
    const message = expectSystemMessage(result);
    expect(message.authorId).toBe(member.id);

    const taskId = /<@task:([0-9A-Z]{26})>/.exec(message.body)![1]!;
    const taskResponse = await call(member, `/tasks/${taskId}`);
    expect(taskResponse.status).toBe(200);
    const task = (await taskResponse.json()) as TaskDto;
    expect(task.projectId).toBe(projectId);
    expect(task.visibility).toBe('public');
    expect(task.status).toBe('todo');
    expect(task.priority).toBe('high');
    expect(task.dueDate).toBe('2026-12-24');
    expect(task.assignee?.id).toBe(assignee.id);

    const page = await history(member, channelId);
    expect(page.items.some((item) => item.id === message.id && item.kind === 'system')).toBe(true);
  });

  it('rejects an assignee who is not a project member without creating anything', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const stranger = await actor();
    const { projectId, channelId } = await createProject(admin, [member]);
    const before = await history(member, channelId);

    const result = await runCommand(
      member,
      channelId,
      'task',
      `Bad assignee <@user:${stranger.id}>`,
    );
    expect(result.kind).toBe('ephemeral');
    if (result.kind === 'ephemeral') expect(result.text).toContain('must be a member');

    const after = await history(member, channelId);
    expect(after.items).toHaveLength(before.items.length);
    const counted = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.projectId, projectId));
    expect(counted).toHaveLength(0);
  });

  it('creates a private personal task outside projects and rejects assignees', async () => {
    const author = await actor();
    const other = await actor();
    const channelId = await createWorkspace(author);

    const result = await runCommand(author, channelId, 'task', 'Personal follow-up p:low');
    const message = expectSystemMessage(result);
    const taskId = /<@task:([0-9A-Z]{26})>/.exec(message.body)![1]!;

    const mine = (await (await call(author, `/tasks/${taskId}`)).json()) as TaskDto;
    expect(mine.projectId).toBeNull();
    expect(mine.visibility).toBe('private');
    expect(mine.priority).toBe('low');
    expect((await call(other, `/tasks/${taskId}`)).status).toBe(404);

    const before = await history(author, channelId);
    const rejected = await runCommand(author, channelId, 'task', `Assigned <@user:${other.id}>`);
    expect(rejected.kind).toBe('ephemeral');
    if (rejected.kind === 'ephemeral') expect(rejected.text).toContain('private personal task');
    expect((await history(author, channelId)).items).toHaveLength(before.items.length);
  });

  it('never exposes a DM-created personal task to the other participant', async () => {
    const author = await actor();
    const other = await actor();
    const dmResponse = await call(author, '/dms', {
      method: 'POST',
      body: JSON.stringify({ userId: other.id }),
    });
    expect(dmResponse.status).toBe(200);
    const channelId = IdResponse.parse(await dmResponse.json()).id;

    const result = await runCommand(author, channelId, 'task', 'Secret DM task');
    const message = expectSystemMessage(result);
    const taskId = /<@task:([0-9A-Z]{26})>/.exec(message.body)![1]!;

    expect((await call(other, `/tasks/${taskId}`)).status).toBe(404);
    const task = (await (await call(author, `/tasks/${taskId}`)).json()) as TaskDto;
    expect(task.visibility).toBe('private');
  });

  it('uses the parent task project for side chats and stays personal otherwise', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const { projectId } = await createProject(admin, [member]);
    const projectTask = await createTask(member, {
      projectId,
      title: `Side chat parent ${Date.now()}`,
    });
    const projectSideChat = await createSideChat(member, 'task', projectTask.id);

    const projectResult = await runCommand(member, projectSideChat, 'task', 'Project side task');
    const projectMessage = expectSystemMessage(projectResult);
    const projectTaskId = /<@task:([0-9A-Z]{26})>/.exec(projectMessage.body)![1]!;
    const created = (await (await call(member, `/tasks/${projectTaskId}`)).json()) as TaskDto;
    expect(created.projectId).toBe(projectId);
    expect(created.visibility).toBe('public');

    const personalTask = await createTask(member, { title: `Personal parent ${Date.now()}` });
    const personalSideChat = await createSideChat(member, 'task', personalTask.id);
    const personalResult = await runCommand(member, personalSideChat, 'task', 'Personal side task');
    const personalMessage = expectSystemMessage(personalResult);
    const personalTaskId = /<@task:([0-9A-Z]{26})>/.exec(personalMessage.body)![1]!;
    const personal = (await (await call(member, `/tasks/${personalTaskId}`)).json()) as TaskDto;
    expect(personal.projectId).toBeNull();
    expect(personal.visibility).toBe('private');
  });

  it('returns ephemeral usage for unknown commands and invalid arguments', async () => {
    const author = await actor();
    const channelId = await createWorkspace(author);

    const unknown = await runCommand(author, channelId, 'nope', '');
    expect(unknown.kind).toBe('ephemeral');
    if (unknown.kind === 'ephemeral') expect(unknown.text).toContain('/task <title>');

    const invalid = await runCommand(author, channelId, 'task', 'No title p:impossible');
    expect(invalid.kind).toBe('ephemeral');
    if (invalid.kind === 'ephemeral') expect(invalid.text).toContain('p: expects');

    const empty = await runCommand(author, channelId, 'task', '');
    expect(empty.kind).toBe('ephemeral');
    if (empty.kind === 'ephemeral') expect(empty.text).toContain('Add a task title');

    // A crafted payload cannot smuggle pre-parsed args past the server: only
    // rawArgs is read and re-parsed, and unknown fields are dropped.
    await resetRateLimit(author.id);
    const forged = await call(author, `/channels/${channelId}/commands/task`, {
      method: 'POST',
      body: JSON.stringify({
        rawArgs: '',
        clientMsgId: `forged-${ids.ulid()}`,
        args: { title: 'Forged title', priority: 'urgent' },
      }),
    });
    expect(forged.status).toBe(200);
    const forgedResult = CommandResultSchema.parse(await forged.json());
    expect(forgedResult.kind).toBe('ephemeral');
    if (forgedResult.kind === 'ephemeral') {
      expect(forgedResult.text).toContain('Add a task title');
    }

    const posted = await history(author, channelId);
    expect(posted.items.filter((item) => item.kind === 'system')).toHaveLength(0);
  });

  it('hides commands from users outside the channel', async () => {
    const owner = await actor();
    const outsider = await actor();
    const channelId = await createWorkspace(owner);

    const response = await call(outsider, `/channels/${channelId}/commands/task`, {
      method: 'POST',
      body: JSON.stringify({ rawArgs: 'Not mine', clientMsgId: `outside-${ids.ulid()}` }),
    });
    expect(response.status).toBe(404);
  });

  it('has a handler for every shared command definition', () => {
    for (const command of commands) {
      expect(commandHandlers[command.name]).toBeDefined();
    }
  });

  it('adds a dummy command with one definition and one handler', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const { channelId: projectChannel } = await createProject(admin, [member]);
    const workspaceChannel = await createWorkspace(member);

    const dummy: CommandDefinition<{ value: string }> = {
      name: 'dummy',
      description: 'Test command',
      usage: '/dummy',
      examples: ['/dummy'],
      availableIn: ['project'],
      parseArgs: () => ({ ok: true, args: { value: 'dummy' } }),
    };
    const dummyHandler: CommandHandler = async () => ({ kind: 'none' });
    const executor = createCommandExecutor([...commands, dummy], {
      ...commandHandlers,
      dummy: dummyHandler,
    });
    const actorArg = { id: member.id, role: member.role, timezone: member.timezone };

    const unavailable = await executor(
      bindings,
      actorArg,
      workspaceChannel,
      'dummy',
      '',
      `dummy-${ids.ulid()}`,
      { skipRateLimit: true },
    );
    expect(unavailable.kind).toBe('ephemeral');
    if (unavailable.kind === 'ephemeral') expect(unavailable.text).toContain('not available');

    const executed = await executor(
      bindings,
      actorArg,
      projectChannel,
      'dummy',
      '',
      `dummy-${ids.ulid()}`,
      { skipRateLimit: true },
    );
    expect(executed).toEqual({ kind: 'none' });
  });

  it('retries a command idempotently by clientMsgId', async () => {
    const author = await actor();
    const channelId = await createWorkspace(author);
    const clientMsgId = `retry-${ids.ulid()}`;

    const first = expectSystemMessage(
      await runCommand(author, channelId, 'task', 'Only once', clientMsgId),
    );
    const second = expectSystemMessage(
      await runCommand(author, channelId, 'task', 'Only once', clientMsgId),
    );
    expect(second.id).toBe(first.id);

    const page = await history(author, channelId);
    expect(page.items.filter((item) => item.kind === 'system')).toHaveLength(1);
  });

  it('rate limits commands through the message bucket', async () => {
    const author = await actor();
    const channelId = await createWorkspace(author);
    const windowStart = Math.floor(Date.now() / 10_000) * 10_000;
    await bindings.KV.put(`rate-limit:messages:user:${author.id}:${windowStart}`, '10');

    const response = await call(author, `/channels/${channelId}/commands/task`, {
      method: 'POST',
      body: JSON.stringify({ rawArgs: 'Rate limited', clientMsgId: `rl-${ids.ulid()}` }),
    });
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBeTruthy();
  });

  it('runs commands over the WebSocket and sends ephemeral results there', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const { channelId } = await createProject(admin, [member]);
    const client = await connectWebSocket({ cookie: member.cookie });
    clients.push(client);
    await client.waitFor('ready');
    await resetRateLimit(member.id);

    client.send({
      t: 'command.run',
      id: 'ws-task-1',
      channelId,
      name: 'task',
      rawArgs: `WS task ${Date.now()} p:urgent`,
      clientMsgId: `ws-${ids.ulid()}`,
    });
    const created = await client.waitFor('message.created', {
      predicate: (frame) => frame.message.kind === 'system',
    });
    expect(created.message.body).toMatch(/^created <@task:/);
    const ack = await client.waitFor('ack', { predicate: (frame) => frame.id === 'ws-task-1' });
    expect(ack.ok).toBe(true);

    client.send({
      t: 'command.run',
      id: 'ws-task-2',
      channelId,
      name: 'missing',
      rawArgs: '',
      clientMsgId: `ws-${ids.ulid()}`,
    });
    const ephemeral = await client.waitFor('command.result', {
      predicate: (frame) => frame.id === 'ws-task-2',
    });
    expect(ephemeral.text).toContain('/task');
  });
});
