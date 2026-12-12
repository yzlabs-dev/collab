import { createIdGenerator } from '@collab/shared';
import { env as workerEnv } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { dispatchEventReminders } from '../src/cron/eventReminders';
import { escalateCriticalNotifications } from '../src/cron/escalation';
import { createDb } from '../src/db/client';
import {
  activityEvents,
  calendarEventAttendees,
  calendarEventReminders,
  calendarEvents,
  calendarReminderDispatches,
  notifications,
  projectMembers,
  projects,
  type UserRow,
} from '../src/db/schema';
import type { Env } from '../src/env';
import type { EmailJob } from '../src/lib/email/types';
import { processActivityEvent } from '../src/queues/events';
import { makeUser } from './factories/users';

const db = createDb((workerEnv as unknown as Env).DB);
const ids = createIdGenerator();
const MINUTE = 60 * 1000;
const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);

let run = 0;

interface Harness {
  env: Env;
  activityIds: string[];
  emailJobs: EmailJob[];
}

/** Captures queue output while keeping the real DB/DO bindings. */
function harness(): Harness {
  const activityIds: string[] = [];
  const emailJobs: EmailJob[] = [];
  const testEnv = {
    ...(workerEnv as unknown as Env),
    Q_EVENTS: {
      send: async () => {},
      sendBatch: async (batch: { body: { activityEventId: string } }[]) => {
        for (const message of batch) activityIds.push(message.body.activityEventId);
      },
    },
    Q_PUSH: { send: async () => {}, sendBatch: async () => {} },
    Q_EMAIL: {
      send: async (body: unknown) => {
        emailJobs.push(body as EmailJob);
      },
      sendBatch: async () => {},
    },
  } as unknown as Env;
  return { env: testEnv, activityIds, emailJobs };
}

async function user(role: 'admin' | 'member' = 'member'): Promise<UserRow> {
  run += 1;
  return makeUser(db, {
    role,
    email: `event-reminder-${run}-${Date.now()}@example.com`,
    name: `Reminder User ${run}`,
  });
}

async function seedProject(createdBy: string, memberIds: string[]): Promise<string> {
  run += 1;
  const id = ids.ulid();
  await db.insert(projects).values({
    id,
    name: `Reminder Project ${run}`,
    description: '',
    createdBy,
    createdAt: NOW,
    updatedAt: NOW,
  });
  if (memberIds.length > 0) {
    await db.insert(projectMembers).values(
      memberIds.map((userId) => ({
        projectId: id,
        userId,
        addedBy: createdBy,
        addedAt: NOW,
      })),
    );
  }
  return id;
}

interface SeedEventOptions {
  projectId: string | null;
  createdBy: string;
  attendees?: { userId: string; response?: 'pending' | 'accepted' | 'declined' }[];
  startsAt?: number;
  offsets?: number[];
  status?: 'scheduled' | 'cancelled';
  deletedAt?: number | null;
  visibility?: 'private' | 'public';
  title?: string;
}

async function seedEvent(options: SeedEventOptions): Promise<string> {
  const id = ids.ulid();
  const startsAt = options.startsAt ?? NOW + 5 * MINUTE;
  await db.insert(calendarEvents).values({
    id,
    projectId: options.projectId,
    visibility: options.projectId === null ? 'private' : (options.visibility ?? 'public'),
    title: options.title ?? 'Planning',
    description: '',
    location: '',
    meetingUrl: null,
    startsAt,
    endsAt: startsAt + 60 * MINUTE,
    allDay: false,
    timezone: 'UTC',
    status: options.status ?? 'scheduled',
    createdBy: options.createdBy,
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    cancelledAt: options.status === 'cancelled' ? NOW : null,
    deletedAt: options.deletedAt ?? null,
  });
  if (options.attendees && options.attendees.length > 0) {
    await db.insert(calendarEventAttendees).values(
      options.attendees.map((attendee) => ({
        eventId: id,
        userId: attendee.userId,
        response: attendee.response ?? 'pending',
      })),
    );
  }
  const offsets = options.offsets ?? [15];
  if (offsets.length > 0) {
    await db
      .insert(calendarEventReminders)
      .values(offsets.map((offsetMinutes) => ({ eventId: id, offsetMinutes })));
  }
  return id;
}

async function consume(harnessState: Harness): Promise<void> {
  const pending = harnessState.activityIds.splice(0);
  for (const id of pending) {
    expect(await processActivityEvent(harnessState.env, id)).toBe(true);
  }
}

async function notificationsFor(userId: string) {
  return db.select().from(notifications).where(eq(notifications.userId, userId));
}

async function dispatches(eventId: string) {
  return db
    .select()
    .from(calendarReminderDispatches)
    .where(eq(calendarReminderDispatches.eventId, eventId));
}

beforeEach(async () => {
  await db.delete(calendarReminderDispatches);
  await db.delete(calendarEventAttendees);
  await db.delete(calendarEventReminders);
  await db.delete(calendarEvents);
  await db.delete(notifications);
  await db.delete(activityEvents);
  await db.delete(projectMembers);
  await db.delete(projects);
});

describe('calendar reminder cron', () => {
  it('sends a late reminder once and never again on repeat runs', async () => {
    const creator = await user();
    const member = await user();
    const projectId = await seedProject(creator.id, [creator.id, member.id]);
    const startsAt = NOW + 5 * MINUTE;
    const eventId = await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }],
      startsAt,
      offsets: [15],
    });
    const state = harness();

    expect(await dispatchEventReminders(state.env, NOW)).toBe(1);
    expect(await dispatchEventReminders(state.env, NOW + MINUTE)).toBe(0);
    expect(await dispatches(eventId)).toHaveLength(1);
    expect(state.activityIds).toHaveLength(1);

    await consume(state);
    const rows = await notificationsFor(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'event.reminder',
      critical: true,
      title: 'Starts in 15 minutes: Planning',
      url: `/calendar?event=${eventId}`,
      dedupeKey: `event.reminder:${eventId}:15:${startsAt}`,
    });
    expect(rows[0]?.escalationDueAt).not.toBeNull();
  });

  it('ignores cancelled, started, deleted, out-of-window and not-yet-due events', async () => {
    const creator = await user();
    const member = await user();
    const projectId = await seedProject(creator.id, [creator.id, member.id]);
    await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }],
      startsAt: NOW + 5 * MINUTE,
      status: 'cancelled',
    });
    await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }],
      startsAt: NOW,
    });
    await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }],
      startsAt: NOW + 5 * MINUTE,
      deletedAt: NOW,
    });
    await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }],
      startsAt: NOW + 8 * 24 * 60 * MINUTE,
      offsets: [10080],
    });
    await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }],
      startsAt: NOW + 20 * MINUTE,
      offsets: [10],
    });
    const state = harness();

    expect(await dispatchEventReminders(state.env, NOW)).toBe(0);
    expect(state.activityIds).toHaveLength(0);
  });

  it('reminds the creator of a personal event and nobody else', async () => {
    const creator = await user();
    const other = await user();
    const eventId = await seedEvent({
      projectId: null,
      createdBy: creator.id,
      startsAt: NOW + 5 * MINUTE,
    });
    const state = harness();

    expect(await dispatchEventReminders(state.env, NOW)).toBe(1);
    await consume(state);
    expect(await notificationsFor(creator.id)).toHaveLength(1);
    expect(await notificationsFor(other.id)).toHaveLength(0);
    expect((await notificationsFor(creator.id))[0]?.url).toBe(`/calendar?event=${eventId}`);
  });

  it('skips declined attendees and keeps dispatched reminders after a later decline', async () => {
    const creator = await user();
    const member = await user();
    const decliner = await user();
    const outsider = await user();
    const projectId = await seedProject(creator.id, [creator.id, member.id, decliner.id]);
    const eventId = await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }, { userId: decliner.id, response: 'declined' }],
      startsAt: NOW + 5 * MINUTE,
    });
    const state = harness();

    expect(await dispatchEventReminders(state.env, NOW)).toBe(1);
    await consume(state);
    expect(await notificationsFor(member.id)).toHaveLength(1);
    expect(await notificationsFor(decliner.id)).toHaveLength(0);
    expect(await notificationsFor(outsider.id)).toHaveLength(0);
    expect(await notificationsFor(creator.id)).toHaveLength(0);

    await db
      .update(calendarEventAttendees)
      .set({ response: 'declined', respondedAt: NOW })
      .where(eq(calendarEventAttendees.userId, member.id));

    expect(await dispatchEventReminders(state.env, NOW + MINUTE)).toBe(0);
    expect(await notificationsFor(member.id)).toHaveLength(1);
    expect(await dispatches(eventId)).toHaveLength(1);
  });

  it('does not notify an attendee removed from the project', async () => {
    const creator = await user();
    const member = await user();
    const projectId = await seedProject(creator.id, [creator.id, member.id]);
    await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }],
      startsAt: NOW + 5 * MINUTE,
    });
    await db.delete(projectMembers).where(eq(projectMembers.userId, member.id));
    const state = harness();

    expect(await dispatchEventReminders(state.env, NOW)).toBe(1);
    await consume(state);
    expect(await notificationsFor(member.id)).toHaveLength(0);
  });

  it('re-arms reminders when starts_at changes', async () => {
    const creator = await user();
    const member = await user();
    const projectId = await seedProject(creator.id, [creator.id, member.id]);
    const firstStart = NOW + 5 * MINUTE;
    const eventId = await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }],
      startsAt: firstStart,
      offsets: [15],
    });
    const state = harness();
    expect(await dispatchEventReminders(state.env, NOW)).toBe(1);
    await consume(state);

    const secondStart = NOW + 20 * MINUTE;
    await db
      .update(calendarEvents)
      .set({ startsAt: secondStart, endsAt: secondStart + 60 * MINUTE, version: 2 })
      .where(eq(calendarEvents.id, eventId));

    expect(await dispatchEventReminders(state.env, NOW + MINUTE)).toBe(0);
    expect(await dispatchEventReminders(state.env, NOW + 10 * MINUTE)).toBe(1);
    await consume(state);

    const rows = await notificationsFor(member.id);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.dedupeKey))).toEqual(
      new Set([
        `event.reminder:${eventId}:15:${firstStart}`,
        `event.reminder:${eventId}:15:${secondStart}`,
      ]),
    );
    expect(
      (await dispatches(eventId)).map((row) => row.startsAtSnapshot).sort((a, b) => a - b),
    ).toEqual([firstStart, secondStart]);
  });

  it('produces a critical notification that becomes email-escalation eligible', async () => {
    const creator = await user();
    const member = await user();
    const projectId = await seedProject(creator.id, [creator.id, member.id]);
    await seedEvent({
      projectId,
      createdBy: creator.id,
      attendees: [{ userId: member.id }],
      startsAt: NOW + 5 * MINUTE,
    });
    const state = harness();

    expect(await dispatchEventReminders(state.env, NOW)).toBe(1);
    await consume(state);

    const [notification] = await notificationsFor(member.id);
    expect(notification?.critical).toBe(true);
    expect(notification?.escalationDueAt).not.toBeNull();

    expect(await escalateCriticalNotifications(state.env, notification!.escalationDueAt!)).toBe(1);
    expect(state.emailJobs).toHaveLength(1);
    expect(state.emailJobs[0]).toMatchObject({
      type: 'critical_digest',
      userId: member.id,
      notificationIds: [notification!.id],
    });
  });
});
