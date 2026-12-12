import { createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { and, eq, inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { reconcileChannels } from '../src/cron/reconcile-channels';
import { createDb } from '../src/db/client';
import {
  activityEvents,
  channelMembers,
  channels,
  documents,
  files,
  projectMembers,
} from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const db = createDb((env as unknown as Env).DB);
const ids = createIdGenerator();
const origin = 'http://localhost:8787';
const bindings = {
  ...env,
  Q_EVENTS: { sendBatch: async () => {} },
};
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

let run = 0;

interface TestActor {
  id: string;
  cookie: string;
}

async function actor(role: 'admin' | 'member' = 'member'): Promise<TestActor> {
  run += 1;
  const user = await makeUser(db, {
    email: `channel-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, cookie: `session=${token}` };
}

async function call(cookie: string | null, path: string, init: RequestInit = {}) {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        ...(cookie ? { cookie, 'x-requested-with': 'collab' } : {}),
        ...(init.headers ?? {}),
      },
    }),
    bindings as unknown as Env,
    ctx,
  );
}

interface Channel {
  id: string;
  kind: string;
  projectId: string | null;
  name: string | null;
  topic: string;
  parentType: string | null;
  parentId: string | null;
  parent: { type: string; id: string; title: string } | null;
  archivedAt: number | null;
  unreadCount: number;
  mentionCount: number;
  members: { userId: string; muted: boolean }[];
}

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

async function createProject(admin: TestActor, memberIds: string[] = []) {
  const response = await call(admin.cookie, '/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Channels ${Date.now()} ${run}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return json<{ id: string }>(response);
}

async function createTask(
  owner: TestActor,
  body: Record<string, unknown>,
): Promise<{ id: string; title: string }> {
  const response = await call(owner.cookie, '/tasks', {
    method: 'POST',
    body: JSON.stringify({ title: 'Task', ...body }),
  });
  expect(response.status).toBe(201);
  return json(response);
}

async function createMilestone(
  projectId: string,
  owner: TestActor,
): Promise<{ id: string; title: string }> {
  const response = await call(owner.cookie, `/projects/${projectId}/milestones`, {
    method: 'POST',
    body: JSON.stringify({ title: 'Milestone' }),
  });
  expect(response.status).toBe(201);
  return json(response);
}

async function createChannel(owner: TestActor, body: Record<string, unknown>): Promise<Channel> {
  const response = await call(owner.cookie, '/channels', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return json(response);
}

async function ensureGeneral(owner: TestActor): Promise<Channel> {
  const browse = await call(owner.cookie, '/channels/browse');
  expect(browse.status).toBe(200);
  const found = (await json<Channel[]>(browse)).find(
    (channel) => channel.name?.toLowerCase() === 'general',
  );
  if (found) {
    const joined = await call(owner.cookie, `/channels/${found.id}/join`, { method: 'POST' });
    expect(joined.status).toBe(200);
    return json(joined);
  }
  return createChannel(owner, { kind: 'workspace', name: 'general' });
}

describe('channel management API', () => {
  it('creates, browses, joins and leaves workspace channels with case-insensitive names', async () => {
    const creator = await actor();
    const other = await actor();
    const outsideAdmin = await actor('admin');
    const name = `Ops ${Date.now()}`;

    const channel = await createChannel(creator, { kind: 'workspace', name, topic: 'Team' });
    expect(channel.kind).toBe('workspace');
    expect(channel.projectId).toBeNull();
    expect(channel.topic).toBe('Team');
    expect(channel.unreadCount).toBe(0);
    expect(channel.mentionCount).toBe(0);
    expect(channel.members.map((member) => member.userId)).toEqual([creator.id]);

    expect((await call(other.cookie, `/channels/${channel.id}`)).status).toBe(404);
    expect((await call(outsideAdmin.cookie, `/channels/${channel.id}`)).status).toBe(404);
    expect(
      (await json<Channel[]>(await call(other.cookie, '/channels'))).some(
        (item) => item.id === channel.id,
      ),
    ).toBe(false);
    expect(
      (await json<Channel[]>(await call(outsideAdmin.cookie, '/channels'))).some(
        (item) => item.id === channel.id,
      ),
    ).toBe(false);

    const browse = await json<Channel[]>(await call(other.cookie, '/channels/browse'));
    expect(browse.some((item) => item.id === channel.id)).toBe(true);

    const joined = await call(other.cookie, `/channels/${channel.id}/join`, { method: 'POST' });
    expect(joined.status).toBe(200);
    expect((await json<Channel>(joined)).members.map((member) => member.userId).sort()).toEqual(
      [creator.id, other.id].sort(),
    );

    expect(
      (await call(other.cookie, `/channels/${channel.id}/leave`, { method: 'POST' })).status,
    ).toBe(204);
    expect((await call(other.cookie, `/channels/${channel.id}`)).status).toBe(404);

    const duplicate = await call(creator.cookie, '/channels', {
      method: 'POST',
      body: JSON.stringify({ kind: 'workspace', name: name.toUpperCase() }),
    });
    expect(duplicate.status).toBe(409);
    expect((await json<{ error: { code: string } }>(duplicate)).error.code).toBe('name_taken');
  });

  it('protects #general from leave, rename and delete', async () => {
    const member = await actor();
    const general = await ensureGeneral(member);

    expect(
      (await call(member.cookie, `/channels/${general.id}/leave`, { method: 'POST' })).status,
    ).toBe(409);
    expect(
      (
        await call(member.cookie, `/channels/${general.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: 'renamed' }),
        })
      ).status,
    ).toBe(409);
    expect(
      (await call(member.cookie, `/channels/${general.id}`, { method: 'DELETE' })).status,
    ).toBe(409);
  });

  it('creates project channels for project members and activity, and rejects outsiders', async () => {
    const admin = await actor('admin');
    const memberA = await actor();
    const memberB = await actor();
    const outsider = await actor();
    const project = await createProject(admin, [memberA.id, memberB.id]);

    const channel = await createChannel(memberA, {
      kind: 'project',
      projectId: project.id,
      name: 'Design',
    });
    expect(channel.projectId).toBe(project.id);
    expect(channel.members.map((member) => member.userId).sort()).toEqual(
      [memberA.id, memberB.id].sort(),
    );

    const duplicate = await call(memberB.cookie, '/channels', {
      method: 'POST',
      body: JSON.stringify({ kind: 'project', projectId: project.id, name: 'design' }),
    });
    expect(duplicate.status).toBe(409);

    const outsiderAttempt = await call(outsider.cookie, '/channels', {
      method: 'POST',
      body: JSON.stringify({ kind: 'project', projectId: project.id, name: 'Nope' }),
    });
    expect(outsiderAttempt.status).toBe(404);

    const adminChannel = await createChannel(admin, {
      kind: 'project',
      projectId: project.id,
      name: 'Admin Room',
    });
    expect(adminChannel.members.some((member) => member.userId === admin.id)).toBe(true);

    const [activity] = await db
      .select()
      .from(activityEvents)
      .where(
        and(eq(activityEvents.type, 'channel.created'), eq(activityEvents.entityId, channel.id)),
      );
    expect(activity?.projectId).toBe(project.id);
    expect(JSON.parse(activity!.payload)).toEqual({ name: 'Design' });

    const listed = await json<Channel[]>(
      await call(memberB.cookie, `/channels?projectId=${project.id}`),
    );
    expect(listed.map((item) => item.name)).toEqual(
      expect.arrayContaining(['general', 'Design', 'Admin Room']),
    );
  });

  it('does not let admins read DMs or channels they are not in', async () => {
    const memberA = await actor();
    const memberB = await actor();
    const admin = await actor('admin');

    const dm = await call(memberA.cookie, '/dms', {
      method: 'POST',
      body: JSON.stringify({ userId: memberB.id }),
    });
    expect(dm.status).toBe(200);
    const dmChannel = await json<Channel>(dm);
    expect(dmChannel.kind).toBe('dm');
    expect((await call(admin.cookie, `/channels/${dmChannel.id}`)).status).toBe(404);
    expect(
      (await json<Channel[]>(await call(admin.cookie, '/channels'))).some(
        (item) => item.id === dmChannel.id,
      ),
    ).toBe(false);
  });
});

describe('direct messages', () => {
  it('is idempotent, keyed by sorted ids, and works under a race', async () => {
    const memberA = await actor();
    const memberB = await actor();

    const first = await call(memberA.cookie, '/dms', {
      method: 'POST',
      body: JSON.stringify({ userId: memberB.id }),
    });
    const second = await call(memberB.cookie, '/dms', {
      method: 'POST',
      body: JSON.stringify({ userId: memberA.id }),
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const firstChannel = await json<Channel>(first);
    const secondChannel = await json<Channel>(second);
    expect(secondChannel.id).toBe(firstChannel.id);
    expect(firstChannel.members.map((member) => member.userId).sort()).toEqual(
      [memberA.id, memberB.id].sort(),
    );

    const racerA = await actor();
    const racerB = await actor();
    const [left, right] = await Promise.all([
      call(racerA.cookie, '/dms', {
        method: 'POST',
        body: JSON.stringify({ userId: racerB.id }),
      }),
      call(racerB.cookie, '/dms', {
        method: 'POST',
        body: JSON.stringify({ userId: racerA.id }),
      }),
    ]);
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    const leftChannel = await json<Channel>(left);
    const rightChannel = await json<Channel>(right);
    expect(leftChannel.id).toBe(rightChannel.id);

    const key = [racerA.id, racerB.id].sort().join(':');
    const rows = await db.select().from(channels).where(eq(channels.dmKey, key));
    expect(rows).toHaveLength(1);
  });

  it('rejects self DMs, disabled users and mutation of DMs', async () => {
    const member = await actor();
    const other = await actor();
    const disabled = await makeUser(db, {
      email: `disabled-${Date.now()}@example.com`,
      status: 'disabled',
    });

    expect(
      (
        await call(member.cookie, '/dms', {
          method: 'POST',
          body: JSON.stringify({ userId: member.id }),
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await call(member.cookie, '/dms', {
          method: 'POST',
          body: JSON.stringify({ userId: disabled.id }),
        })
      ).status,
    ).toBe(404);

    const dm = await json<Channel>(
      await call(member.cookie, '/dms', {
        method: 'POST',
        body: JSON.stringify({ userId: other.id }),
      }),
    );
    expect(
      (
        await call(member.cookie, `/channels/${dm.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ topic: 'Nope' }),
        })
      ).status,
    ).toBe(409);
    expect((await call(member.cookie, `/channels/${dm.id}`, { method: 'DELETE' })).status).toBe(
      409,
    );
  });
});

describe('side chats', () => {
  it('mirrors public, private and personal parent audiences and archives with the parent', async () => {
    const admin = await actor('admin');
    const memberA = await actor();
    const memberB = await actor();
    const outsider = await actor();
    const project = await createProject(admin, [memberA.id, memberB.id]);

    const publicTask = await createTask(memberA, {
      projectId: project.id,
      title: 'Public task',
    });
    const publicChatResponse = await call(memberA.cookie, '/side-chats', {
      method: 'POST',
      body: JSON.stringify({ parentType: 'task', parentId: publicTask.id }),
    });
    expect(publicChatResponse.status).toBe(201);
    const publicChat = await json<Channel>(publicChatResponse);
    expect(publicChat.kind).toBe('side');
    expect(publicChat.name).toBe('Public task');
    expect(publicChat.parentType).toBe('task');
    expect(publicChat.parent).toEqual({
      type: 'task',
      id: publicTask.id,
      title: 'Public task',
    });
    expect(publicChat.members.map((member) => member.userId).sort()).toEqual(
      [memberA.id, memberB.id].sort(),
    );
    expect((await call(memberB.cookie, `/channels/${publicChat.id}`)).status).toBe(200);
    expect((await call(outsider.cookie, `/channels/${publicChat.id}`)).status).toBe(404);
    expect(
      (
        await call(outsider.cookie, '/side-chats', {
          method: 'POST',
          body: JSON.stringify({ parentType: 'task', parentId: publicTask.id }),
        })
      ).status,
    ).toBe(404);

    const privateTask = await createTask(memberA, {
      projectId: project.id,
      title: 'Private task',
      visibility: 'private',
    });
    expect(
      (
        await call(memberB.cookie, '/side-chats', {
          method: 'POST',
          body: JSON.stringify({ parentType: 'task', parentId: privateTask.id }),
        })
      ).status,
    ).toBe(404);
    const privateChat = await json<Channel>(
      await call(memberA.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'task', parentId: privateTask.id }),
      }),
    );
    expect(privateChat.members.map((member) => member.userId)).toEqual([memberA.id]);
    expect(privateChat.name).toBe('Private task');
    expect(privateChat.parent).toEqual({
      type: 'task',
      id: privateTask.id,
      title: 'Private task',
    });
    expect((await call(memberB.cookie, `/channels/${privateChat.id}`)).status).toBe(404);

    // A non-member who somehow retains a row still gets no parent title.
    await db.insert(channelMembers).values({
      channelId: privateChat.id,
      userId: memberB.id,
      joinedAt: Date.now(),
    });
    const leaked = await json<Channel[]>(
      await call(memberB.cookie, '/channels?kind=side&includeArchived=true'),
    );
    expect(leaked.find((item) => item.id === privateChat.id)?.parent).toBeNull();
    expect(leaked.find((item) => item.id === privateChat.id)?.name).toBeNull();

    const personalTask = await createTask(memberA, {
      title: 'Personal task',
      visibility: 'private',
    });
    const personalChat = await json<Channel>(
      await call(memberA.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'task', parentId: personalTask.id }),
      }),
    );
    expect(personalChat.projectId).toBeNull();
    expect(personalChat.members.map((member) => member.userId)).toEqual([memberA.id]);

    const milestone = await createMilestone(project.id, memberA);
    const milestoneChat = await json<Channel>(
      await call(memberB.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'milestone', parentId: milestone.id }),
      }),
    );
    expect(milestoneChat.members.map((member) => member.userId).sort()).toEqual(
      [memberA.id, memberB.id].sort(),
    );
    expect(milestoneChat.parent).toEqual({
      type: 'milestone',
      id: milestone.id,
      title: 'Milestone',
    });

    expect(
      (await call(memberA.cookie, `/tasks/${publicTask.id}`, { method: 'DELETE' })).status,
    ).toBe(204);
    const archived = await json<Channel[]>(
      await call(memberA.cookie, `/channels?kind=side&includeArchived=true`),
    );
    const archivedPublic = archived.find((item) => item.id === publicChat.id);
    expect(archivedPublic?.archivedAt).not.toBeNull();
    // The deleted parent is unreadable, so neither the parent nor its copied name leaks.
    expect(archivedPublic?.parent).toBeNull();
    expect(archivedPublic?.name).toBeNull();
    const defaultList = await json<Channel[]>(await call(memberA.cookie, '/channels?kind=side'));
    expect(defaultList.some((item) => item.id === publicChat.id)).toBe(false);

    expect(
      (await call(memberA.cookie, `/milestones/${milestone.id}`, { method: 'DELETE' })).status,
    ).toBe(204);
    const archivedAfterMilestone = await json<Channel[]>(
      await call(memberB.cookie, '/channels?kind=side&includeArchived=true'),
    );
    expect(
      archivedAfterMilestone.find((item) => item.id === milestoneChat.id)?.archivedAt,
    ).not.toBeNull();
  });

  it('supports document parents and archives their side chats on delete', async () => {
    const admin = await actor('admin');
    const memberA = await actor();
    const memberB = await actor();
    const project = await createProject(admin, [memberA.id, memberB.id]);
    const now = Date.now();

    const publicFileId = ids.ulid();
    const publicDocumentId = ids.ulid();
    await db.insert(files).values({
      id: publicFileId,
      r2Key: `test/${publicFileId}`,
      name: 'Public document',
      mimeType: 'text/plain',
      sizeBytes: 1,
      uploadedBy: memberA.id,
      createdAt: now,
    });
    await db.insert(documents).values({
      id: publicDocumentId,
      fileId: publicFileId,
      projectId: project.id,
      visibility: 'public',
      name: 'Public document',
      createdBy: memberA.id,
      createdAt: now,
      updatedAt: now,
    });

    const projectChat = await json<Channel>(
      await call(memberB.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'document', parentId: publicDocumentId }),
      }),
    );
    expect(projectChat.parent).toEqual({
      type: 'document',
      id: publicDocumentId,
      title: 'Public document',
    });
    expect(projectChat.members.map((member) => member.userId).sort()).toEqual(
      [memberA.id, memberB.id].sort(),
    );

    const personalFileId = ids.ulid();
    const personalDocumentId = ids.ulid();
    await db.insert(files).values({
      id: personalFileId,
      r2Key: `test/${personalFileId}`,
      name: 'Personal document',
      mimeType: 'text/plain',
      sizeBytes: 1,
      uploadedBy: memberA.id,
      createdAt: now,
    });
    await db.insert(documents).values({
      id: personalDocumentId,
      fileId: personalFileId,
      projectId: null,
      visibility: 'private',
      name: 'Personal document',
      createdBy: memberA.id,
      createdAt: now,
      updatedAt: now,
    });
    const personalChat = await json<Channel>(
      await call(memberA.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'document', parentId: personalDocumentId }),
      }),
    );
    expect(personalChat.projectId).toBeNull();
    expect(personalChat.members.map((member) => member.userId)).toEqual([memberA.id]);
    expect(personalChat.parent?.title).toBe('Personal document');

    expect(
      (await call(memberA.cookie, `/documents/${publicDocumentId}`, { method: 'DELETE' })).status,
    ).toBe(204);
    const archived = await json<Channel[]>(
      await call(memberB.cookie, '/channels?kind=side&includeArchived=true'),
    );
    expect(archived.find((item) => item.id === projectChat.id)?.archivedAt).not.toBeNull();
  });

  it('lets the creator or an admin rename, archive, unarchive and delete a side chat', async () => {
    const admin = await actor('admin');
    const memberA = await actor();
    const memberB = await actor();
    const project = await createProject(admin, [memberA.id, memberB.id]);
    const task = await createTask(memberA, { projectId: project.id, title: 'Lifecycle task' });
    const chat = await json<Channel>(
      await call(memberA.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'task', parentId: task.id }),
      }),
    );

    for (const init of [
      { method: 'PATCH', body: JSON.stringify({ name: 'Nope' }) },
      { method: 'PATCH', body: JSON.stringify({ archived: true }) },
      { method: 'DELETE' },
    ]) {
      expect((await call(memberB.cookie, `/channels/${chat.id}`, init)).status).toBe(403);
    }

    const renamed = await call(memberA.cookie, `/channels/${chat.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Renamed side chat' }),
    });
    expect(renamed.status).toBe(200);
    expect((await json<Channel>(renamed)).name).toBe('Renamed side chat');

    const archived = await json<Channel>(
      await call(memberA.cookie, `/channels/${chat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: true }),
      }),
    );
    expect(archived.archivedAt).not.toBeNull();
    expect(
      (await json<Channel[]>(await call(memberA.cookie, '/channels?kind=side'))).some(
        (item) => item.id === chat.id,
      ),
    ).toBe(false);
    expect(
      (
        await json<Channel[]>(
          await call(memberA.cookie, '/channels?kind=side&includeArchived=true'),
        )
      ).some((item) => item.id === chat.id),
    ).toBe(true);

    const unarchived = await json<Channel>(
      await call(memberA.cookie, `/channels/${chat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: false }),
      }),
    );
    expect(unarchived.archivedAt).toBeNull();

    // Admins manage a side chat they did not create once they can see it.
    await db.insert(channelMembers).values({
      channelId: chat.id,
      userId: admin.id,
      joinedAt: Date.now(),
    });
    expect(
      (
        await call(admin.cookie, `/channels/${chat.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: 'Admin renamed' }),
        })
      ).status,
    ).toBe(200);
    expect((await call(admin.cookie, `/channels/${chat.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await call(memberA.cookie, `/channels/${chat.id}`)).status).toBe(404);
  });
});

describe('channel management permissions', () => {
  it('allows creator or admin to rename, archive and delete; excludes DMs and general', async () => {
    const creator = await actor();
    const member = await actor();
    const admin = await actor('admin');
    const name = `Manage ${Date.now()}`;
    const channel = await createChannel(creator, { kind: 'workspace', name });

    await call(member.cookie, `/channels/${channel.id}/join`, { method: 'POST' });

    expect(
      (
        await call(member.cookie, `/channels/${channel.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: `${name} 2` }),
        })
      ).status,
    ).toBe(403);
    expect(
      (await call(member.cookie, `/channels/${channel.id}`, { method: 'DELETE' })).status,
    ).toBe(403);

    expect((await call(admin.cookie, `/channels/${channel.id}`)).status).toBe(404);
    await call(admin.cookie, `/channels/${channel.id}/join`, { method: 'POST' });

    const renamed = await call(admin.cookie, `/channels/${channel.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: `${name} 3`, topic: 'Managed' }),
    });
    expect(renamed.status).toBe(200);
    expect((await json<Channel>(renamed)).topic).toBe('Managed');

    const archived = await call(admin.cookie, `/channels/${channel.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ archived: true }),
    });
    expect((await json<Channel>(archived)).archivedAt).not.toBeNull();
    expect(
      (await json<Channel[]>(await call(admin.cookie, '/channels'))).some(
        (item) => item.id === channel.id,
      ),
    ).toBe(false);
    expect(
      (await json<Channel[]>(await call(admin.cookie, '/channels?includeArchived=true'))).some(
        (item) => item.id === channel.id,
      ),
    ).toBe(true);

    const unarchived = await call(admin.cookie, `/channels/${channel.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ archived: false }),
    });
    expect((await json<Channel>(unarchived)).archivedAt).toBeNull();

    expect((await call(admin.cookie, `/channels/${channel.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await call(admin.cookie, `/channels/${channel.id}`)).status).toBe(404);
  });

  it('removes a removed project member from project channels and project side chats', async () => {
    const admin = await actor('admin');
    const memberA = await actor();
    const memberB = await actor();
    const project = await createProject(admin, [memberA.id, memberB.id]);
    const task = await createTask(memberA, { projectId: project.id, title: 'Audience' });
    const sideChat = await json<Channel>(
      await call(memberA.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'task', parentId: task.id }),
      }),
    );
    expect(sideChat.members.some((member) => member.userId === memberB.id)).toBe(true);

    const general = (
      await json<Channel[]>(await call(memberB.cookie, `/channels?projectId=${project.id}`))
    ).find((item) => item.name === 'general');
    expect(general).toBeDefined();

    expect(
      (
        await call(admin.cookie, `/projects/${project.id}/members/${memberB.id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(204);

    expect((await call(memberB.cookie, `/channels/${general!.id}`)).status).toBe(404);
    expect((await call(memberB.cookie, `/channels/${sideChat.id}`)).status).toBe(404);
    expect(
      (await json<Channel[]>(await call(memberB.cookie, '/channels'))).some(
        (item) => item.projectId === project.id,
      ),
    ).toBe(false);

    // The side chat's creator also loses access once they leave the project.
    expect(
      (
        await call(admin.cookie, `/projects/${project.id}/members/${memberA.id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(204);
    expect((await call(memberA.cookie, `/channels/${sideChat.id}`)).status).toBe(404);
  });
});

describe('reconcile cron', () => {
  it('repairs channel membership drift for project channels', async () => {
    const admin = await actor('admin');
    const memberA = await actor();
    const memberB = await actor();
    const outsider = await actor();
    const project = await createProject(admin, [memberA.id, memberB.id]);

    const general = (
      await json<Channel[]>(await call(memberA.cookie, `/channels?projectId=${project.id}`))
    ).find((item) => item.name === 'general');
    expect(general).toBeDefined();

    await db
      .delete(channelMembers)
      .where(and(eq(channelMembers.channelId, general!.id), eq(channelMembers.userId, memberA.id)));
    await db.insert(channelMembers).values({
      channelId: general!.id,
      userId: outsider.id,
      joinedAt: Date.now(),
    });

    const result = await reconcileChannels(bindings as unknown as Env);
    expect(result.projects).toBeGreaterThan(0);
    expect(result.added).toBeGreaterThanOrEqual(1);
    expect(result.removed).toBeGreaterThanOrEqual(1);

    const members = await db
      .select({ userId: channelMembers.userId })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, general!.id));
    const ids = members.map((row) => row.userId);
    expect(ids).toContain(memberA.id);
    expect(ids).toContain(memberB.id);
    expect(ids).not.toContain(outsider.id);
  });

  it('keeps private side chats limited to their author during reconcile', async () => {
    const admin = await actor('admin');
    const memberA = await actor();
    const memberB = await actor();
    const project = await createProject(admin, [memberA.id, memberB.id]);
    const privateTask = await createTask(memberA, {
      projectId: project.id,
      title: 'Private audience',
      visibility: 'private',
    });
    const chat = await json<Channel>(
      await call(memberA.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'task', parentId: privateTask.id }),
      }),
    );

    await reconcileChannels(bindings as unknown as Env);

    const rows = await db
      .select({ userId: channelMembers.userId })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, chat.id));
    expect(rows.map((row) => row.userId)).toEqual([memberA.id]);
  });
});

describe('project membership rows stay in sync', () => {
  it('adds a new project member to every existing project channel', async () => {
    const admin = await actor('admin');
    const memberA = await actor();
    const memberB = await actor();
    const project = await createProject(admin, [memberA.id]);
    await createChannel(memberA, {
      kind: 'project',
      projectId: project.id,
      name: `Extra ${Date.now()}`,
    });
    const privateTask = await createTask(memberA, {
      projectId: project.id,
      title: 'Private side chat audience',
      visibility: 'private',
    });
    const privateChat = await json<Channel>(
      await call(memberA.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'task', parentId: privateTask.id }),
      }),
    );
    const publicTask = await createTask(memberA, {
      projectId: project.id,
      title: 'Public side chat audience',
    });
    const publicChat = await json<Channel>(
      await call(memberA.cookie, '/side-chats', {
        method: 'POST',
        body: JSON.stringify({ parentType: 'task', parentId: publicTask.id }),
      }),
    );

    const add = await call(admin.cookie, `/projects/${project.id}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId: memberB.id }),
    });
    expect(add.status).toBe(204);

    const projectChannels = await db
      .select({ id: channels.id })
      .from(channels)
      .where(and(eq(channels.projectId, project.id), eq(channels.kind, 'project')));
    const rows = await db
      .select({ channelId: channelMembers.channelId, userId: channelMembers.userId })
      .from(channelMembers)
      .where(
        inArray(
          channelMembers.channelId,
          projectChannels.map((channel) => channel.id),
        ),
      );
    for (const channel of projectChannels) {
      expect(rows.some((row) => row.channelId === channel.id && row.userId === memberB.id)).toBe(
        true,
      );
    }
    const projectMemberRows = await db
      .select({ userId: projectMembers.userId })
      .from(projectMembers)
      .where(eq(projectMembers.projectId, project.id));
    expect(projectMemberRows.map((row) => row.userId)).toContain(memberB.id);

    const privateChatMembers = await db
      .select({ userId: channelMembers.userId })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, privateChat.id));
    expect(privateChatMembers.map((row) => row.userId)).toEqual([memberA.id]);

    const publicChatMembers = await db
      .select({ userId: channelMembers.userId })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, publicChat.id));
    expect(publicChatMembers.map((row) => row.userId).sort()).toEqual(
      [memberA.id, memberB.id].sort(),
    );
  });
});
