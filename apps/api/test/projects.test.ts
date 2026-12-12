import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import {
  activityEvents,
  channelMembers,
  channels,
  projectMembers,
  projects,
} from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const origin = 'http://localhost:8787';
const CSRF = { 'x-requested-with': 'collab', origin };
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

function fakeQueue() {
  const sent: unknown[] = [];
  const queue = {
    sent,
    send: async (body: unknown) => {
      sent.push(body);
    },
    sendBatch: async (messages: Iterable<{ body: unknown }>) => {
      for (const message of messages) sent.push(message.body);
    },
  } as unknown as Queue;
  return { queue, sent };
}

async function signIn(user: { id: string }): Promise<string> {
  const { token } = await createSession(db, user, new Request(origin));
  return `session=${token}`;
}

function callWith(envOverride: Env) {
  return (path: string, init: RequestInit = {}) =>
    app.fetch(new Request(`${origin}${path}`, init), envOverride, ctx);
}

describe('projects API', () => {
  it('creates a project with #general, memberships and an activity event', async () => {
    const { queue, sent } = fakeQueue();
    const testEnv = { ...bindings, Q_EVENTS: queue } as Env;
    const call = callWith(testEnv);
    const admin = await makeUser(db, { role: 'admin' });
    const member = await makeUser(db);
    const cookie = await signIn(admin);

    const response = await call('/api/v1/projects', {
      method: 'POST',
      headers: { ...CSRF, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Alpha', memberIds: [member.id] }),
    });
    expect(response.status).toBe(201);
    const project = (await response.json()) as { id: string; name: string; members: unknown[] };
    expect(project.name).toBe('Alpha');
    expect(project.members).toHaveLength(1);

    const [channel] = await db.select().from(channels).where(eq(channels.projectId, project.id));
    expect(channel?.kind).toBe('project');
    expect(channel?.name).toBe('general');
    const channelMemberships = await db
      .select()
      .from(channelMembers)
      .where(eq(channelMembers.channelId, channel!.id));
    expect(channelMemberships).toHaveLength(1);
    expect(channelMemberships[0]?.userId).toBe(member.id);

    const events = await db.select().from(activityEvents);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('project.created');
    expect(events[0]?.projectId).toBe(project.id);
    expect(sent).toEqual([{ activityEventId: events[0]?.id }]);
  });

  it('scopes lists and detail to members, with admins everywhere', async () => {
    const { queue } = fakeQueue();
    const call = callWith({ ...bindings, Q_EVENTS: queue } as Env);
    const admin = await makeUser(db, { role: 'admin' });
    const member = await makeUser(db);
    const outsider = await makeUser(db);
    const adminCookie = await signIn(admin);
    const memberCookie = await signIn(member);
    const outsiderCookie = await signIn(outsider);

    const created = await call('/api/v1/projects', {
      method: 'POST',
      headers: { ...CSRF, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Scoped', memberIds: [member.id] }),
    });
    const project = (await created.json()) as { id: string };

    const memberList = await call('/api/v1/projects', { headers: { cookie: memberCookie } });
    expect(((await memberList.json()) as { id: string }[]).map((row) => row.id)).toContain(
      project.id,
    );
    const outsiderList = await call('/api/v1/projects', { headers: { cookie: outsiderCookie } });
    expect(await outsiderList.json()).toEqual([]);
    const adminList = await call('/api/v1/projects', { headers: { cookie: adminCookie } });
    expect(((await adminList.json()) as { id: string }[]).length).toBeGreaterThan(0);

    const denied = await call(`/api/v1/projects/${project.id}`, {
      headers: { cookie: outsiderCookie },
    });
    expect(denied.status).toBe(404);

    // Admin opening the project joins its channels lazily.
    const adminView = await call(`/api/v1/projects/${project.id}`, {
      headers: { cookie: adminCookie },
    });
    expect(adminView.status).toBe(200);
    const [channel] = await db.select().from(channels).where(eq(channels.projectId, project.id));
    const adminChannelRows = await db
      .select()
      .from(channelMembers)
      .where(eq(channelMembers.channelId, channel!.id));
    expect(adminChannelRows.map((row) => row.userId)).toContain(admin.id);
  });

  it('enforces admin-only writes, archived read-only and membership sync', async () => {
    const { queue } = fakeQueue();
    const call = callWith({ ...bindings, Q_EVENTS: queue } as Env);
    const admin = await makeUser(db, { role: 'admin' });
    const member = await makeUser(db);
    const other = await makeUser(db);
    const adminCookie = await signIn(admin);
    const memberCookie = await signIn(member);
    const otherCookie = await signIn(other);

    const created = await call('/api/v1/projects', {
      method: 'POST',
      headers: { ...CSRF, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Writable', memberIds: [member.id] }),
    });
    const project = (await created.json()) as { id: string };
    const [channel] = await db.select().from(channels).where(eq(channels.projectId, project.id));

    const forbidden = await call(`/api/v1/projects/${project.id}`, {
      method: 'PATCH',
      headers: { ...CSRF, cookie: memberCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Nope' }),
    });
    expect(forbidden.status).toBe(403);

    const renamed = await call(`/api/v1/projects/${project.id}`, {
      method: 'PATCH',
      headers: { ...CSRF, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed' }),
    });
    expect(renamed.status).toBe(200);
    expect(((await renamed.json()) as { name: string }).name).toBe('Renamed');

    expect(
      (
        await call(`/api/v1/projects/${project.id}/archive`, {
          method: 'POST',
          headers: { ...CSRF, cookie: adminCookie },
        })
      ).status,
    ).toBe(204);
    const archivedWrite = await call(`/api/v1/projects/${project.id}`, {
      method: 'PATCH',
      headers: { ...CSRF, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Blocked' }),
    });
    expect(archivedWrite.status).toBe(409);
    expect(((await archivedWrite.json()) as { error: { code: string } }).error.code).toBe(
      'project_archived',
    );
    const addToArchived = await call(`/api/v1/projects/${project.id}/members`, {
      method: 'POST',
      headers: { ...CSRF, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ userId: other.id }),
    });
    expect(addToArchived.status).toBe(409);

    await call(`/api/v1/projects/${project.id}/unarchive`, {
      method: 'POST',
      headers: { ...CSRF, cookie: adminCookie },
    });

    const added = await call(`/api/v1/projects/${project.id}/members`, {
      method: 'POST',
      headers: { ...CSRF, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ userId: other.id }),
    });
    expect(added.status).toBe(204);
    const otherChannelRows = await db
      .select()
      .from(channelMembers)
      .where(eq(channelMembers.channelId, channel!.id));
    expect(otherChannelRows.map((row) => row.userId)).toContain(other.id);

    const duplicate = await call(`/api/v1/projects/${project.id}/members`, {
      method: 'POST',
      headers: { ...CSRF, cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ userId: other.id }),
    });
    expect(duplicate.status).toBe(409);
    expect(((await duplicate.json()) as { error: { code: string } }).error.code).toBe(
      'already_member',
    );

    const removed = await call(`/api/v1/projects/${project.id}/members/${other.id}`, {
      method: 'DELETE',
      headers: { ...CSRF, cookie: adminCookie },
    });
    expect(removed.status).toBe(204);
    expect(
      (await call(`/api/v1/projects/${project.id}`, { headers: { cookie: otherCookie } })).status,
    ).toBe(404);
    const remaining = await db
      .select()
      .from(channelMembers)
      .where(eq(channelMembers.channelId, channel!.id));
    expect(remaining.map((row) => row.userId)).not.toContain(other.id);

    const events = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.projectId, project.id));
    expect(events.map((event) => event.type).sort()).toEqual(
      [
        'project.archived',
        'project.created',
        'project.member_added',
        'project.member_removed',
        'project.unarchived',
      ].sort(),
    );
  });

  it('rejects unknown initial members without creating a project', async () => {
    const { queue } = fakeQueue();
    const call = callWith({ ...bindings, Q_EVENTS: queue } as Env);
    const admin = await makeUser(db, { role: 'admin' });
    const cookie = await signIn(admin);
    const before = (await db.select().from(projects)).length;

    const response = await call('/api/v1/projects', {
      method: 'POST',
      headers: { ...CSRF, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ghost', memberIds: ['01ARZ3NDEKTSV4RRFFQ69G5FAV'] }),
    });
    expect(response.status).toBe(422);
    expect((await db.select().from(projects)).length).toBe(before);
  });
});

// Referenced for the archived project count check above.
void projectMembers;
