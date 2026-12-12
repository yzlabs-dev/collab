import {
  AppErrorShape,
  type ChannelDto,
  type MentionResolveResponse,
  type MentionSearchResponse,
  type MessageDto,
  type ProjectDto,
} from '@collab/shared';
import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createIdGenerator } from '@collab/shared';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import {
  activityEvents,
  channels,
  documents,
  files,
  messageMentions,
  milestones,
  notes,
  tasks,
} from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const bindings = {
  ...(env as unknown as Env),
  Q_EVENTS: { sendBatch: async () => {} },
} as unknown as Env;
const db = createDb(bindings.DB);
const CSRF = { 'x-requested-with': 'collab', origin: 'http://localhost:8787' };
const ids = createIdGenerator();

interface TestActor {
  id: string;
  role: 'admin' | 'member';
  cookie: string;
}

let run = 0;

async function actor(role: 'admin' | 'member'): Promise<TestActor> {
  run += 1;
  const user = await makeUser(db, {
    email: `mentions-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request('http://localhost:8787'));
  return { id: user.id, role, cookie: `session=${token}` };
}

async function call(cookie: string, path: string, init: RequestInit = {}): Promise<Response> {
  return app.fetch(
    new Request(`http://localhost:8787/api/v1${path}`, {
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

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

async function resetRateLimit(userId: string): Promise<void> {
  const windowStart = Math.floor(Date.now() / 10_000) * 10_000;
  await bindings.KV.delete(`rate-limit:messages:user:${userId}:${windowStart}`);
}

async function send(actor: TestActor, channelId: string, body: string): Promise<Response> {
  await resetRateLimit(actor.id);
  return call(actor.cookie, `/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ clientMsgId: `mention-${ids.ulid()}`, body }),
  });
}

async function createProject(
  admin: TestActor,
  members: TestActor[],
  name: string,
): Promise<{ project: ProjectDto; channelId: string }> {
  const response = await call(admin.cookie, '/projects', {
    method: 'POST',
    body: JSON.stringify({
      name: `${name} ${Date.now()}-${run}`,
      description: '',
      memberIds: [admin.id, ...members.map((member) => member.id)],
    }),
  });
  expect(response.status).toBe(201);
  const project = await json<ProjectDto>(response);
  const channel = await db
    .select()
    .from(channels)
    .where(and(eq(channels.projectId, project.id), eq(channels.kind, 'project')))
    .get();
  expect(channel).toBeTruthy();
  return { project, channelId: channel!.id };
}

interface SeedItem {
  id: string;
  title: string;
}

async function seedItems(
  admin: TestActor,
  projectId: string,
): Promise<{
  publicTask: SeedItem;
  privateTask: SeedItem;
  milestone: SeedItem;
  publicNote: SeedItem;
  privateNote: SeedItem;
  document: SeedItem;
}> {
  const now = Date.now();
  const publicTask = { id: ids.ulid(), title: `Public task ${run}` };
  const privateTask = { id: ids.ulid(), title: `Private task ${run}` };
  await db.insert(tasks).values([
    {
      id: publicTask.id,
      projectId,
      title: publicTask.title,
      description: '',
      status: 'todo',
      priority: 'medium',
      position: 'a0',
      visibility: 'public',
      createdBy: admin.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: privateTask.id,
      projectId,
      title: privateTask.title,
      description: '',
      status: 'todo',
      priority: 'medium',
      position: 'a1',
      visibility: 'private',
      createdBy: admin.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const milestone = { id: ids.ulid(), title: `Milestone ${run}` };
  await db.insert(milestones).values({
    id: milestone.id,
    projectId,
    title: milestone.title,
    description: '',
    status: 'open',
    position: 'a0',
    createdBy: admin.id,
    createdAt: now,
    updatedAt: now,
  });

  const publicNote = { id: ids.ulid(), title: `Public note ${run}` };
  const privateNote = { id: ids.ulid(), title: `Private note ${run}` };
  await db.insert(notes).values([
    {
      id: publicNote.id,
      projectId,
      visibility: 'public',
      title: publicNote.title,
      bodyMd: '',
      createdBy: admin.id,
      lastEditedBy: admin.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: privateNote.id,
      projectId,
      visibility: 'private',
      title: privateNote.title,
      bodyMd: '',
      createdBy: admin.id,
      lastEditedBy: admin.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const fileId = ids.ulid();
  const document = { id: ids.ulid(), title: `Document ${run}` };
  await db.insert(files).values({
    id: fileId,
    r2Key: `test/${fileId}`,
    name: document.title,
    mimeType: 'text/plain',
    sizeBytes: 1,
    uploadedBy: admin.id,
    createdAt: now,
  });
  await db.insert(documents).values({
    id: document.id,
    fileId,
    projectId,
    visibility: 'public',
    name: document.title,
    createdBy: admin.id,
    createdAt: now,
    updatedAt: now,
  });

  return { publicTask, privateTask, milestone, publicNote, privateNote, document };
}

function mention(type: string, id: string): string {
  return type === 'all' ? '<@all>' : `<@${type}:${id}>`;
}

async function expectInvalid(response: Response, token: string): Promise<void> {
  expect(response.status).toBe(422);
  const body = AppErrorShape.parse(await json(response));
  expect(body.error.code).toBe('validation_failed');
  expect(body.error.details).toMatchObject({ mentions: expect.arrayContaining([token]) });
}

describe('mention validation on messages', () => {
  it('accepts members, rejects outsiders and applies every-member item rules', async () => {
    const admin = await actor('admin');
    const member = await actor('member');
    const other = await actor('member');
    const outsider = await actor('member');
    const { project, channelId } = await createProject(admin, [member, other], 'Mentions');
    const { publicTask, privateTask } = await seedItems(admin, project.id);
    const second = await createProject(admin, [], 'Second project');
    const foreignTask = await seedItems(admin, second.project.id);

    const valid = await send(member, channelId, `Hello ${mention('user', admin.id)}`);
    expect(valid.status).toBe(201);
    const validMessage = await json<MessageDto>(valid);
    const rows = await db
      .select()
      .from(messageMentions)
      .where(eq(messageMentions.messageId, validMessage.id));
    expect(rows).toEqual([expect.objectContaining({ targetType: 'user', targetId: admin.id })]);

    await expectInvalid(
      await send(member, channelId, `Hi ${mention('user', outsider.id)}`),
      mention('user', outsider.id),
    );
    await expectInvalid(
      await send(member, channelId, `See ${mention('task', privateTask.id)}`),
      mention('task', privateTask.id),
    );
    await expectInvalid(
      await send(member, channelId, `See ${mention('task', foreignTask.publicTask.id)}`),
      mention('task', foreignTask.publicTask.id),
    );
    await expectInvalid(
      await send(member, channelId, `See ${mention('note', foreignTask.publicNote.id)}`),
      mention('note', foreignTask.publicNote.id),
    );
    expect((await send(member, channelId, `See ${mention('task', publicTask.id)}`)).status).toBe(
      201,
    );
    expect((await send(member, channelId, 'Everyone <@all>')).status).toBe(201);
  });

  it('rejects @all in DMs and item mentions in workspace channels and DMs', async () => {
    const first = await actor('member');
    const second = await actor('member');
    const admin = await actor('admin');
    const { project } = await createProject(admin, [], 'Mention DMs');
    const { publicTask } = await seedItems(admin, project.id);

    const dmResponse = await call(first.cookie, '/dms', {
      method: 'POST',
      body: JSON.stringify({ userId: second.id }),
    });
    expect(dmResponse.status).toBe(200);
    const dm = await json<ChannelDto>(dmResponse);
    await expectInvalid(await send(first, dm.id, '<@all>'), '<@all>');
    await expectInvalid(
      await send(first, dm.id, `See ${mention('task', publicTask.id)}`),
      mention('task', publicTask.id),
    );

    const workspaceResponse = await call(first.cookie, '/channels', {
      method: 'POST',
      body: JSON.stringify({ kind: 'workspace', name: `mentions-${Date.now()}` }),
    });
    expect(workspaceResponse.status).toBe(201);
    const workspace = await json<ChannelDto>(workspaceResponse);
    expect(
      (await call(second.cookie, `/channels/${workspace.id}/join`, { method: 'POST' })).status,
    ).toBe(200);
    await expectInvalid(
      await send(first, workspace.id, `See ${mention('task', publicTask.id)}`),
      mention('task', publicTask.id),
    );
    expect((await send(first, workspace.id, 'Hi <@all>')).status).toBe(201);
  });

  it('allows the side-chat parent and public project items, but not private ones', async () => {
    const admin = await actor('admin');
    const member = await actor('member');
    const { project } = await createProject(admin, [member], 'Mentions side');
    const { publicTask, privateTask, privateNote, document } = await seedItems(admin, project.id);

    const sideResponse = await call(member.cookie, '/side-chats', {
      method: 'POST',
      body: JSON.stringify({ parentType: 'task', parentId: publicTask.id }),
    });
    expect(sideResponse.status).toBe(201);
    const side = await json<ChannelDto>(sideResponse);

    expect((await send(member, side.id, `Parent ${mention('task', publicTask.id)}`)).status).toBe(
      201,
    );
    await expectInvalid(
      await send(member, side.id, `Private ${mention('task', privateTask.id)}`),
      mention('task', privateTask.id),
    );

    const documentSideResponse = await call(member.cookie, '/side-chats', {
      method: 'POST',
      body: JSON.stringify({ parentType: 'document', parentId: document.id }),
    });
    expect(documentSideResponse.status).toBe(201);
    const documentSide = await json<ChannelDto>(documentSideResponse);
    expect(
      (await send(member, documentSide.id, `Doc ${mention('document', document.id)}`)).status,
    ).toBe(201);
    await expectInvalid(
      await send(member, documentSide.id, `Note ${mention('note', privateNote.id)}`),
      mention('note', privateNote.id),
    );
  });
});

describe('mentions resolve and search', () => {
  it('resolves labels per viewer and never labels unreadable items', async () => {
    const admin = await actor('admin');
    const member = await actor('member');
    const outsider = await actor('member');
    const { project } = await createProject(admin, [member], 'Resolve');
    const { publicTask, privateTask, milestone, publicNote, document } = await seedItems(
      admin,
      project.id,
    );
    const second = await createProject(admin, [], 'Resolve other');
    const foreign = await seedItems(admin, second.project.id);

    const items = [
      { type: 'user', id: admin.id },
      { type: 'all', id: 'all' },
      { type: 'task', id: publicTask.id },
      { type: 'task', id: privateTask.id },
      { type: 'milestone', id: milestone.id },
      { type: 'note', id: publicNote.id },
      { type: 'document', id: document.id },
      { type: 'task', id: foreign.publicTask.id },
    ];
    const response = await call(member.cookie, '/mentions/resolve', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
    expect(response.status).toBe(200);
    const resolved = await json<MentionResolveResponse>(response);
    expect(resolved).toHaveLength(items.length);

    const byKey = new Map(resolved.map((item) => [`${item.type}:${item.id}`, item]));
    expect(byKey.get(`user:${admin.id}`)).toMatchObject({ accessible: true, label: 'Test User' });
    expect(byKey.get(`task:${publicTask.id}`)).toMatchObject({
      accessible: true,
      label: publicTask.title,
    });
    expect(byKey.get(`task:${privateTask.id}`)).toEqual({
      type: 'task',
      id: privateTask.id,
      accessible: false,
    });
    expect(byKey.get(`task:${foreign.publicTask.id}`)).toEqual({
      type: 'task',
      id: foreign.publicTask.id,
      accessible: false,
    });
    expect(byKey.get(`milestone:${milestone.id}`)?.accessible).toBe(true);
    expect(byKey.get(`note:${publicNote.id}`)?.accessible).toBe(true);
    expect(byKey.get(`document:${document.id}`)?.accessible).toBe(true);

    const adminResponse = await call(admin.cookie, '/mentions/resolve', {
      method: 'POST',
      body: JSON.stringify({ items: [{ type: 'task', id: privateTask.id }] }),
    });
    const adminResolved = await json<MentionResolveResponse>(adminResponse);
    expect(adminResolved[0]).toMatchObject({ accessible: true, label: privateTask.title });

    const outsiderResponse = await call(outsider.cookie, '/mentions/resolve', {
      method: 'POST',
      body: JSON.stringify({ items: [{ type: 'task', id: publicTask.id }] }),
    });
    expect((await json<MentionResolveResponse>(outsiderResponse))[0]?.accessible).toBe(false);
  });

  it('searches only candidates that would pass validation for the channel', async () => {
    const admin = await actor('admin');
    const member = await actor('member');
    const { project, channelId } = await createProject(admin, [member], 'Search');
    const { publicTask, privateTask, publicNote, privateNote } = await seedItems(admin, project.id);

    const search = async (query: string, types?: string) =>
      json<MentionSearchResponse>(
        await call(
          member.cookie,
          `/mentions/search?channelId=${channelId}&q=${encodeURIComponent(query)}${types ? `&types=${types}` : ''}`,
        ),
      );

    const tasks = await search('task');
    expect(tasks.users).toEqual([]);
    expect(tasks.items.map((item) => item.id)).toContain(publicTask.id);
    expect(tasks.items.map((item) => item.id)).not.toContain(privateTask.id);

    const privateSearch = await search('Private');
    expect(privateSearch.items).toEqual([]);

    const users = await search('');
    expect(users.users.map((user) => user.id)).toEqual(
      expect.arrayContaining([admin.id, member.id]),
    );
    expect(users.items).toEqual([]);

    const notesOnly = await search('note', 'note');
    expect(notesOnly.users).toEqual([]);
    expect(notesOnly.items.map((item) => item.id)).toContain(publicNote.id);
    expect(notesOnly.items.map((item) => item.id)).not.toContain(privateNote.id);

    const workspaceResponse = await call(member.cookie, '/channels', {
      method: 'POST',
      body: JSON.stringify({ kind: 'workspace', name: `search-${Date.now()}` }),
    });
    const workspace = await json<ChannelDto>(workspaceResponse);
    const workspaceSearch = await json<MentionSearchResponse>(
      await call(member.cookie, `/mentions/search?channelId=${workspace.id}&q=task`),
    );
    expect(workspaceSearch.items).toEqual([]);

    const outsider = await actor('member');
    const denied = await call(outsider.cookie, `/mentions/search?channelId=${channelId}&q=task`);
    expect(denied.status).toBe(404);
  });
});

describe('message mention persistence and activity', () => {
  it('replaces rows on edit and notifies only newly added mentions', async () => {
    const admin = await actor('admin');
    const member = await actor('member');
    const other = await actor('member');
    const { channelId } = await createProject(admin, [member, other], 'Edits');

    const createdResponse = await send(member, channelId, `Hi ${mention('user', admin.id)}`);
    expect(createdResponse.status).toBe(201);
    const created = await json<MessageDto>(createdResponse);

    async function mentionRows() {
      return db.select().from(messageMentions).where(eq(messageMentions.messageId, created.id));
    }
    async function mentionEvents() {
      return db
        .select()
        .from(activityEvents)
        .where(
          and(eq(activityEvents.type, 'message.mention'), eq(activityEvents.entityId, created.id)),
        );
    }

    expect((await mentionRows()).map((row) => row.targetId)).toEqual([admin.id]);
    expect((await mentionEvents()).map((row) => row.audienceUserId)).toEqual([admin.id]);

    const editedResponse = await call(member.cookie, `/messages/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        body: `Hi ${mention('user', admin.id)} and ${mention('user', other.id)}`,
      }),
    });
    expect(editedResponse.status).toBe(200);
    expect((await mentionRows()).map((row) => row.targetId).sort()).toEqual(
      [admin.id, other.id].sort(),
    );
    expect((await mentionEvents()).map((row) => row.audienceUserId).sort()).toEqual(
      [admin.id, other.id].sort(),
    );

    const removed = await call(member.cookie, `/messages/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ body: `Hi ${mention('user', admin.id)}` }),
    });
    expect(removed.status).toBe(200);
    expect((await mentionRows()).map((row) => row.targetId)).toEqual([admin.id]);
    // Earlier events stay after the mention is removed.
    expect((await mentionEvents()).map((row) => row.audienceUserId).sort()).toEqual(
      [admin.id, other.id].sort(),
    );

    await call(member.cookie, `/messages/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        body: `Hi ${mention('user', admin.id)} and ${mention('user', other.id)}`,
      }),
    });
    const otherEvents = (await mentionEvents()).filter(
      (event) => event.audienceUserId === other.id,
    );
    expect(otherEvents).toHaveLength(2);
  });

  it('expands @all to every other member and skips the author', async () => {
    const admin = await actor('admin');
    const member = await actor('member');
    const other = await actor('member');
    const { channelId } = await createProject(admin, [member, other], 'All');

    const response = await send(member, channelId, 'Attention <@all>');
    expect(response.status).toBe(201);
    const message = await json<MessageDto>(response);
    const events = await db
      .select()
      .from(activityEvents)
      .where(
        and(eq(activityEvents.type, 'message.mention'), eq(activityEvents.entityId, message.id)),
      );
    expect(events.map((event) => event.audienceUserId).sort()).toEqual([admin.id, other.id].sort());
  });
});

describe('task comment mentions', () => {
  it('reuses the rules table with comment visibility', async () => {
    const admin = await actor('admin');
    const member = await actor('member');
    const { project } = await createProject(admin, [member], 'Comments');
    const { publicTask, privateTask } = await seedItems(admin, project.id);

    const valid = await call(member.cookie, `/tasks/${publicTask.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({
        body: `cc ${mention('user', admin.id)} and ${mention('task', publicTask.id)}`,
      }),
    });
    expect(valid.status).toBe(201);

    await expectInvalid(
      await call(member.cookie, `/tasks/${publicTask.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: `private ${mention('task', privateTask.id)}` }),
      }),
      mention('task', privateTask.id),
    );
    await expectInvalid(
      await call(member.cookie, `/tasks/${publicTask.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: '<@all>' }),
      }),
      '<@all>',
    );
  });
});
