import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { activityEvents } from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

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

const DAY = 24 * 60 * 60 * 1000;
const JUNE_FROM = Date.UTC(2026, 5, 1);
const JUNE_TO = Date.UTC(2026, 5, 30, 23, 59, 59, 999);

let run = 0;

async function actor(role: 'admin' | 'member' = 'member', timezone = 'UTC') {
  run += 1;
  const user = await makeUser(db, {
    email: `calendar-${role}-${Date.now()}-${run}@example.com`,
    role,
    timezone,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { user, cookie: `session=${token}` };
}

async function call(cookie: string | null, path: string, init: RequestInit = {}) {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        'x-requested-with': 'collab',
        ...(cookie ? { cookie } : {}),
        ...(init.headers ?? {}),
      },
    }),
    bindings as unknown as Env,
    ctx,
  );
}

async function projectFor(cookie: string, memberIds: string[]) {
  const response = await call(cookie, '/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Calendar ${Date.now()} ${Math.random()}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

type Event = {
  id: string;
  projectId: string | null;
  visibility: string;
  title: string;
  description: string;
  location: string;
  meetingUrl: string | null;
  startsAt: number;
  endsAt: number;
  allDay: boolean;
  timezone: string;
  status: string;
  version: number;
  attendees: { id: string; response: string; respondedAt: number | null }[];
  reminderOffsets: number[];
};

async function createEvent(cookie: string, body: Record<string, unknown>): Promise<Event> {
  const response = await call(cookie, '/calendar/events', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return (await response.json()) as Event;
}

async function activities(type: string, entityId: string) {
  return db
    .select()
    .from(activityEvents)
    .where(and(eq(activityEvents.type, type), eq(activityEvents.entityId, entityId)));
}

async function range(cookie: string, query: string) {
  return call(cookie, `/calendar?${query}`);
}

describe('calendar API', () => {
  it('forces personal events private and keeps them out of other feeds and activity', async () => {
    const admin = await actor('admin');
    const author = await actor('member');
    const other = await actor('member');

    const personal = await createEvent(author.cookie, {
      title: 'Personal focus time',
      visibility: 'public',
      startsAt: Date.UTC(2026, 5, 10, 9),
      endsAt: Date.UTC(2026, 5, 10, 10),
    });
    expect(personal.projectId).toBeNull();
    expect(personal.visibility).toBe('private');
    expect(personal.reminderOffsets).toEqual([15]);
    expect(personal.timezone).toBe('UTC');

    for (const reader of [admin, other]) {
      expect((await call(reader.cookie, `/calendar/events/${personal.id}`)).status).toBe(404);
      const listing = (await (
        await range(reader.cookie, `from=${JUNE_FROM}&to=${JUNE_TO}`)
      ).json()) as { events: { id: string }[] };
      expect(listing.events.map((event) => event.id)).not.toContain(personal.id);
    }
    expect((await activities('event.created', personal.id)).length).toBe(0);

    const selfOnly = await call(author.cookie, '/calendar/events', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Personal with guest',
        startsAt: Date.UTC(2026, 5, 11, 9),
        endsAt: Date.UTC(2026, 5, 11, 10),
        attendeeIds: [other.user.id],
      }),
    });
    expect(selfOnly.status).toBe(422);
  });

  it('uses the creator timezone for all-day boundaries', async () => {
    const author = await actor('member', 'Europe/Berlin');
    const event = await createEvent(author.cookie, {
      title: 'All-day offsite',
      startsAt: Date.UTC(2026, 6, 1, 10),
      endsAt: Date.UTC(2026, 6, 1, 12),
      allDay: true,
    });
    expect(event.timezone).toBe('Europe/Berlin');
    // 1 July 2026 in Berlin is UTC+2.
    expect(event.startsAt).toBe(Date.UTC(2026, 5, 30, 22));
    expect(event.endsAt).toBe(Date.UTC(2026, 6, 1, 21, 59, 59, 999));
  });

  it('validates project event input', async () => {
    const admin = await actor('admin');
    const creator = await actor();
    const member = await actor();
    const outsider = await actor();
    const project = await projectFor(admin.cookie, [creator.user.id, member.user.id]);

    const base = {
      projectId: project.id,
      title: 'Sprint review',
      startsAt: Date.UTC(2026, 5, 12, 10),
      endsAt: Date.UTC(2026, 5, 12, 11),
    };
    const nonMember = await call(creator.cookie, '/calendar/events', {
      method: 'POST',
      body: JSON.stringify({ ...base, attendeeIds: [outsider.user.id] }),
    });
    expect(nonMember.status).toBe(422);
    expect(((await nonMember.json()) as { error: { code: string } }).error.code).toBe(
      'validation_failed',
    );

    const tooManyReminders = await call(creator.cookie, '/calendar/events', {
      method: 'POST',
      body: JSON.stringify({ ...base, reminderOffsets: [5, 10, 15, 30] }),
    });
    expect(tooManyReminders.status).toBe(422);

    const inverted = await call(creator.cookie, '/calendar/events', {
      method: 'POST',
      body: JSON.stringify({ ...base, endsAt: base.startsAt - 1 }),
    });
    expect(inverted.status).toBe(422);

    const badUrl = await call(creator.cookie, '/calendar/events', {
      method: 'POST',
      body: JSON.stringify({ ...base, meetingUrl: 'ftp://meet.example.com' }),
    });
    expect(badUrl.status).toBe(422);

    const created = await createEvent(creator.cookie, {
      ...base,
      attendeeIds: [member.user.id],
      reminderOffsets: [60, 15],
      meetingUrl: 'https://meet.example.com/room',
    });
    expect(created.attendees.map((attendee) => attendee.id)).toEqual([member.user.id]);
    expect(created.reminderOffsets).toEqual([15, 60]);

    const createdActivity = await activities('event.created', created.id);
    expect(createdActivity).toHaveLength(1);
    expect(createdActivity[0]?.projectId).toBe(project.id);
    expect(JSON.parse(createdActivity[0]?.payload ?? '{}')).toEqual({
      title: 'Sprint review',
      startsAt: base.startsAt,
      attendeeIds: [member.user.id],
    });
  });

  it('notifies only notifiable updates and cancellation, never deletion', async () => {
    const admin = await actor('admin');
    const creator = await actor();
    const member = await actor();
    const project = await projectFor(admin.cookie, [creator.user.id, member.user.id]);

    const event = await createEvent(creator.cookie, {
      projectId: project.id,
      title: 'Planning',
      startsAt: Date.UTC(2026, 5, 15, 9),
      endsAt: Date.UTC(2026, 5, 15, 10),
      attendeeIds: [member.user.id],
    });

    const descriptionOnly = await call(creator.cookie, `/calendar/events/${event.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ version: 1, description: 'Agenda added' }),
    });
    expect(descriptionOnly.status).toBe(200);
    expect((await activities('event.updated', event.id)).length).toBe(0);

    const timeChange = await call(creator.cookie, `/calendar/events/${event.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        version: 2,
        startsAt: Date.UTC(2026, 5, 15, 11),
        endsAt: Date.UTC(2026, 5, 15, 12),
      }),
    });
    expect(timeChange.status).toBe(200);
    const updated = await activities('event.updated', event.id);
    expect(updated).toHaveLength(1);
    expect(JSON.parse(updated[0]?.payload ?? '{}')).toEqual({
      title: 'Planning',
      startsAt: Date.UTC(2026, 5, 15, 11),
      attendeeIds: [member.user.id],
    });

    const stale = await call(creator.cookie, `/calendar/events/${event.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ version: 1, title: 'Stale' }),
    });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe(
      'version_conflict',
    );

    const cancelled = await call(creator.cookie, `/calendar/events/${event.id}/cancel`, {
      method: 'POST',
    });
    expect(cancelled.status).toBe(200);
    expect(((await cancelled.json()) as Event).status).toBe('cancelled');
    const cancelActivity = await activities('event.cancelled', event.id);
    expect(cancelActivity).toHaveLength(1);
    expect(JSON.parse(cancelActivity[0]?.payload ?? '{}')).toEqual({
      title: 'Planning',
      startsAt: Date.UTC(2026, 5, 15, 11),
      attendeeIds: [member.user.id],
    });

    const second = await createEvent(creator.cookie, {
      projectId: project.id,
      title: 'Doomed',
      startsAt: Date.UTC(2026, 5, 16, 9),
      endsAt: Date.UTC(2026, 5, 16, 10),
    });
    expect(
      (await call(creator.cookie, `/calendar/events/${second.id}`, { method: 'DELETE' })).status,
    ).toBe(204);
    expect((await activities('event.updated', second.id)).length).toBe(0);
    expect((await activities('event.cancelled', second.id)).length).toBe(0);
    expect((await call(creator.cookie, `/calendar/events/${second.id}`)).status).toBe(404);
  });

  it('records newly added attendees on the update activity', async () => {
    const admin = await actor('admin');
    const creator = await actor();
    const member = await actor();
    const added = await actor();
    const project = await projectFor(admin.cookie, [
      creator.user.id,
      member.user.id,
      added.user.id,
    ]);

    const event = await createEvent(creator.cookie, {
      projectId: project.id,
      title: 'Planning',
      startsAt: Date.UTC(2026, 5, 14, 9),
      endsAt: Date.UTC(2026, 5, 14, 10),
      attendeeIds: [member.user.id],
    });
    const response = await call(creator.cookie, `/calendar/events/${event.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        version: 1,
        attendeeIds: [member.user.id, added.user.id],
      }),
    });
    expect(response.status).toBe(200);

    const updated = await activities('event.updated', event.id);
    expect(updated).toHaveLength(1);
    expect(JSON.parse(updated[0]?.payload ?? '{}')).toEqual({
      title: 'Planning',
      startsAt: Date.UTC(2026, 5, 14, 9),
      attendeeIds: [member.user.id, added.user.id],
      addedAttendeeIds: [added.user.id],
    });
  });

  it('reports range and overlay visibility with a 62-day cap', async () => {
    const admin = await actor('admin');
    const memberA = await actor();
    const memberA2 = await actor();
    const outsider = await actor();
    const project = await projectFor(admin.cookie, [memberA.user.id, memberA2.user.id]);
    const otherProject = await projectFor(admin.cookie, [memberA2.user.id]);

    const personal = await createEvent(memberA.cookie, {
      title: 'Personal',
      startsAt: Date.UTC(2026, 5, 5, 9),
      endsAt: Date.UTC(2026, 5, 5, 10),
    });
    const privateEvent = await createEvent(memberA.cookie, {
      projectId: project.id,
      title: 'Private plan',
      visibility: 'private',
      startsAt: Date.UTC(2026, 5, 6, 9),
      endsAt: Date.UTC(2026, 5, 6, 10),
    });
    expect((await activities('event.created', privateEvent.id)).length).toBe(0);
    const shared = await createEvent(memberA.cookie, {
      projectId: project.id,
      title: 'Shared',
      startsAt: Date.UTC(2026, 5, 7, 9),
      endsAt: Date.UTC(2026, 5, 7, 10),
    });
    const secondProjectEvent = await createEvent(memberA2.cookie, {
      projectId: otherProject.id,
      title: 'Elsewhere',
      startsAt: Date.UTC(2026, 5, 8, 9),
      endsAt: Date.UTC(2026, 5, 8, 10),
    });

    await call(admin.cookie, `/projects/${project.id}/milestones`, {
      method: 'POST',
      body: JSON.stringify({ title: 'Shared milestone', dueDate: '2026-06-15' }),
    });
    await call(admin.cookie, `/projects/${otherProject.id}/milestones`, {
      method: 'POST',
      body: JSON.stringify({ title: 'Hidden milestone', dueDate: '2026-06-16' }),
    });
    const publicTask = await call(memberA2.cookie, '/tasks', {
      method: 'POST',
      body: JSON.stringify({
        projectId: project.id,
        title: 'Shared due task',
        assigneeId: memberA.user.id,
        dueDate: '2026-06-12',
      }),
    });
    expect(publicTask.status).toBe(201);
    const privateTask = await call(memberA2.cookie, '/tasks', {
      method: 'POST',
      body: JSON.stringify({
        projectId: project.id,
        title: 'A2 private task',
        visibility: 'private',
        dueDate: '2026-06-13',
      }),
    });
    expect(privateTask.status).toBe(201);
    const hiddenTask = await call(memberA2.cookie, '/tasks', {
      method: 'POST',
      body: JSON.stringify({
        projectId: otherProject.id,
        title: 'Hidden project task',
        assigneeId: memberA2.user.id,
        dueDate: '2026-06-14',
      }),
    });
    expect(hiddenTask.status).toBe(201);

    const a2 = (await (await range(memberA2.cookie, `from=${JUNE_FROM}&to=${JUNE_TO}`)).json()) as {
      events: { id: string }[];
      overlays: { id: string; kind: string; title: string; projectId: string | null }[];
    };
    const a2EventIds = a2.events.map((event) => event.id);
    expect(a2EventIds).toContain(shared.id);
    expect(a2EventIds).toContain(secondProjectEvent.id);
    expect(a2EventIds).not.toContain(privateEvent.id);
    expect(a2EventIds).not.toContain(personal.id);
    const a2OverlayTitles = a2.overlays.map((item) => item.title);
    expect(a2OverlayTitles).toEqual(
      expect.arrayContaining(['Shared milestone', 'A2 private task', 'Shared due task']),
    );

    const a1 = (await (await range(memberA.cookie, `from=${JUNE_FROM}&to=${JUNE_TO}`)).json()) as {
      events: { id: string }[];
      overlays: { kind: string; title: string; projectId: string | null }[];
    };
    expect(a1.events.map((event) => event.id)).toEqual(
      expect.arrayContaining([personal.id, shared.id]),
    );
    expect(a1.events.map((event) => event.id)).not.toContain(secondProjectEvent.id);
    expect(a1.events.map((event) => event.id)).toContain(privateEvent.id);
    expect(a1.overlays.map((item) => item.title)).toEqual(
      expect.arrayContaining(['Shared milestone', 'Shared due task']),
    );
    expect(a1.overlays.map((item) => item.title)).not.toContain('A2 private task');
    expect(a1.overlays.map((item) => item.title)).not.toContain('Hidden milestone');
    expect(a1.overlays.map((item) => item.title)).not.toContain('Hidden project task');

    const outsiderRange = (await (
      await range(outsider.cookie, `from=${JUNE_FROM}&to=${JUNE_TO}`)
    ).json()) as { events: { id: string }[]; overlays: { id: string }[] };
    expect(outsiderRange.events).toHaveLength(0);
    expect(outsiderRange.overlays).toHaveLength(0);

    const scoped = (await (
      await range(memberA2.cookie, `from=${JUNE_FROM}&to=${JUNE_TO}&projectId=${project.id}`)
    ).json()) as { events: { id: string }[]; overlays: { title: string }[] };
    expect(scoped.events.map((event) => event.id)).toEqual([shared.id]);
    expect(scoped.overlays.map((item) => item.title)).toContain('Shared milestone');
    expect(scoped.overlays.map((item) => item.title)).not.toContain('Hidden project task');

    const eventsOnly = (await (
      await range(memberA2.cookie, `from=${JUNE_FROM}&to=${JUNE_TO}&include=events`)
    ).json()) as { overlays: unknown[] };
    expect(eventsOnly.overlays).toHaveLength(0);

    expect(
      (await range(outsider.cookie, `from=${JUNE_FROM}&to=${JUNE_FROM + 63 * DAY}`)).status,
    ).toBe(422);
    // Exactly 62 days is allowed.
    expect(
      (await range(memberA2.cookie, `from=${JUNE_FROM}&to=${JUNE_FROM + 62 * DAY}`)).status,
    ).toBe(200);
    expect((await range(memberA2.cookie, `from=${JUNE_TO}&to=${JUNE_FROM}`)).status).toBe(422);
  });

  it('lets attendees respond and rejects non-attendees', async () => {
    const admin = await actor('admin');
    const creator = await actor();
    const member = await actor();
    const outsider = await actor();
    const project = await projectFor(admin.cookie, [creator.user.id, member.user.id]);
    const event = await createEvent(creator.cookie, {
      projectId: project.id,
      title: 'Kickoff',
      startsAt: Date.UTC(2026, 5, 20, 9),
      endsAt: Date.UTC(2026, 5, 20, 10),
      attendeeIds: [member.user.id],
    });

    const accepted = await call(member.cookie, `/calendar/events/${event.id}/response`, {
      method: 'PUT',
      body: JSON.stringify({ response: 'accepted' }),
    });
    expect(accepted.status).toBe(200);
    const acceptedEvent = (await accepted.json()) as Event;
    const attendee = acceptedEvent.attendees.find((entry) => entry.id === member.user.id);
    expect(attendee?.response).toBe('accepted');
    expect(attendee?.respondedAt).not.toBeNull();

    expect(
      (
        await call(creator.cookie, `/calendar/events/${event.id}/response`, {
          method: 'PUT',
          body: JSON.stringify({ response: 'declined' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(outsider.cookie, `/calendar/events/${event.id}/response`, {
          method: 'PUT',
          body: JSON.stringify({ response: 'declined' }),
        })
      ).status,
    ).toBe(404);
  });

  it('rejects writes in archived projects', async () => {
    const admin = await actor('admin');
    const creator = await actor();
    const project = await projectFor(admin.cookie, [creator.user.id]);
    const event = await createEvent(creator.cookie, {
      projectId: project.id,
      title: 'Before archive',
      startsAt: Date.UTC(2026, 5, 22, 9),
      endsAt: Date.UTC(2026, 5, 22, 10),
    });

    expect(
      (await call(admin.cookie, `/projects/${project.id}/archive`, { method: 'POST' })).status,
    ).toBe(204);

    const writes = [
      await call(creator.cookie, '/calendar/events', {
        method: 'POST',
        body: JSON.stringify({
          projectId: project.id,
          title: 'Blocked',
          startsAt: Date.UTC(2026, 5, 23, 9),
          endsAt: Date.UTC(2026, 5, 23, 10),
        }),
      }),
      await call(creator.cookie, `/calendar/events/${event.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ version: 1, title: 'Blocked' }),
      }),
      await call(creator.cookie, `/calendar/events/${event.id}/cancel`, { method: 'POST' }),
      await call(creator.cookie, `/calendar/events/${event.id}`, { method: 'DELETE' }),
    ];
    for (const response of writes) {
      expect(response.status).toBe(409);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        'project_archived',
      );
    }
    expect((await call(creator.cookie, `/calendar/events/${event.id}`)).status).toBe(200);
  });
});
