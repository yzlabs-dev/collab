import {
  AppError,
  createIdGenerator,
  DEFAULT_TIMEZONE,
  formatDateOnly,
  type CalendarEventDto,
  type CalendarQuery,
  type CalendarRangeDto,
  type CalendarResponse,
  type CreateEventInput,
  type OverlayItemDto,
  type UpdateEventInput,
} from '@collab/shared';
import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../db/client';
import {
  calendarEventAttendees,
  calendarEventReminders,
  calendarEvents,
  projects,
  users,
  type CalendarEventRow,
} from '../db/schema';
import type { Env } from '../env';
import { assertProjectWritable } from '../policy/loaders';
import { canAccessProject, canDelete, canEdit, canPublish, canRead, isAdmin } from '../policy';
import { projectAccessSql, scopedReadSql } from '../policy/sql';
import { emitActivity, flushActivity, type PreparedActivity } from './activity';

const ids = createIdGenerator();

type Actor = { id: string; role: 'admin' | 'member' };
type ProjectRow = typeof projects.$inferSelect;
type AttendeeDto = CalendarEventDto['attendees'][number];

interface EventWithRelations {
  row: CalendarEventRow;
  attendees: AttendeeDto[];
  reminderOffsets: number[];
}

function zonedParts(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const value = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

/** Offset of `timeZone` from UTC at `ms`, in milliseconds. */
function offsetAt(ms: number, timeZone: string): number {
  const parts = zonedParts(ms, timeZone);
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    ms % 1000,
  );
  return localAsUtc - ms;
}

/** UTC milliseconds of a wall-clock time in `timeZone` (two passes handle DST). */
function localToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timeZone: string,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const first = guess - offsetAt(guess, timeZone);
  return guess - offsetAt(first, timeZone);
}

function startOfDay(ms: number, timeZone: string): number {
  const parts = zonedParts(ms, timeZone);
  return localToUtc(parts.year, parts.month, parts.day, 0, 0, 0, 0, timeZone);
}

function endOfDay(ms: number, timeZone: string): number {
  const parts = zonedParts(ms, timeZone);
  return localToUtc(parts.year, parts.month, parts.day, 23, 59, 59, 999, timeZone);
}

/** All-day events store the first and last millisecond of their days in `timeZone`. */
function normalizeAllDayRange(
  startsAt: number,
  endsAt: number,
  timeZone: string,
): { startsAt: number; endsAt: number } {
  return {
    startsAt: startOfDay(startsAt, timeZone),
    endsAt: endOfDay(endsAt, timeZone),
  };
}

function assertRange(startsAt: number, endsAt: number): void {
  if (endsAt < startsAt) {
    throw new AppError('validation_failed', 'endsAt must not be before startsAt', {
      field: 'endsAt',
    });
  }
}

function scopedItem(row: CalendarEventRow) {
  return {
    kind: 'calendar_event' as const,
    projectId: row.projectId,
    visibility: row.visibility,
    createdBy: row.createdBy,
    deletedAt: row.deletedAt,
  };
}

async function projectFor(db: Database, projectId: string): Promise<ProjectRow> {
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new AppError('not_found');
  return project;
}

async function hasProjectAccess(db: Database, actor: Actor, projectId: string): Promise<boolean> {
  if (isAdmin(actor)) return true;
  const row = await db.get<{ user_id: string }>(
    sql`select user_id from project_members where project_id = ${projectId} and user_id = ${actor.id}`,
  );
  return Boolean(row);
}

async function accessibleProject(
  db: Database,
  actor: Actor,
  projectId: string,
): Promise<ProjectRow> {
  const project = await projectFor(db, projectId);
  if (!canAccessProject(actor, await hasProjectAccess(db, actor, projectId))) {
    throw new AppError('not_found');
  }
  return project;
}

async function creatorTimezone(db: Database, actorId: string): Promise<string> {
  const row = await db
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, actorId))
    .get();
  return row?.timezone ?? DEFAULT_TIMEZONE;
}

async function readableEventRow(
  db: Database,
  actor: Actor,
  id: string,
): Promise<CalendarEventRow | null> {
  const row = await db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, id), isNull(calendarEvents.deletedAt)))
    .get();
  if (!row) return null;
  const access = row.projectId ? await hasProjectAccess(db, actor, row.projectId) : false;
  return canRead(actor, scopedItem(row), access) ? row : null;
}

async function loadReadableEvent(
  db: Database,
  actor: Actor,
  id: string,
): Promise<{ row: CalendarEventRow; hasAccess: boolean }> {
  const row = await readableEventRow(db, actor, id);
  if (!row) throw new AppError('not_found');
  const hasAccess = row.projectId ? await hasProjectAccess(db, actor, row.projectId) : false;
  return { row, hasAccess };
}

function assertCanEdit(actor: Actor, row: CalendarEventRow, hasAccess: boolean): void {
  if (!canEdit(actor, scopedItem(row), hasAccess)) {
    throw new AppError('forbidden');
  }
}

/** Project events are writable only while their project is active. */
async function writableProject(db: Database, projectId: string | null): Promise<void> {
  if (!projectId) return;
  assertProjectWritable(await projectFor(db, projectId));
}

async function remindersFor(db: Database, eventIds: string[]): Promise<Map<string, number[]>> {
  if (eventIds.length === 0) return new Map();
  const rows = await db
    .select({
      eventId: calendarEventReminders.eventId,
      offsetMinutes: calendarEventReminders.offsetMinutes,
    })
    .from(calendarEventReminders)
    .where(inArray(calendarEventReminders.eventId, eventIds))
    .orderBy(asc(calendarEventReminders.offsetMinutes));
  const map = new Map<string, number[]>();
  for (const row of rows) {
    const list = map.get(row.eventId) ?? [];
    list.push(row.offsetMinutes);
    map.set(row.eventId, list);
  }
  return map;
}

async function attendeesFor(db: Database, eventIds: string[]): Promise<Map<string, AttendeeDto[]>> {
  if (eventIds.length === 0) return new Map();
  const rows = await db
    .select({
      eventId: calendarEventAttendees.eventId,
      userId: calendarEventAttendees.userId,
      response: calendarEventAttendees.response,
      respondedAt: calendarEventAttendees.respondedAt,
      name: users.name,
      avatarUrl: users.avatarUrl,
    })
    .from(calendarEventAttendees)
    .innerJoin(users, eq(users.id, calendarEventAttendees.userId))
    .where(inArray(calendarEventAttendees.eventId, eventIds))
    .orderBy(asc(users.name), asc(users.id));
  const map = new Map<string, AttendeeDto[]>();
  for (const row of rows) {
    const list = map.get(row.eventId) ?? [];
    list.push({
      id: row.userId,
      name: row.name,
      avatarUrl: row.avatarUrl,
      response: row.response,
      respondedAt: row.respondedAt,
    });
    map.set(row.eventId, list);
  }
  return map;
}

function toDto(event: EventWithRelations): CalendarEventDto {
  const { row } = event;
  return {
    id: row.id,
    projectId: row.projectId,
    visibility: row.visibility,
    title: row.title,
    description: row.description,
    location: row.location,
    meetingUrl: row.meetingUrl,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    allDay: row.allDay,
    timezone: row.timezone,
    status: row.status,
    createdBy: row.createdBy,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    cancelledAt: row.cancelledAt,
    attendees: event.attendees,
    reminderOffsets: event.reminderOffsets,
  };
}

async function eventDto(db: Database, row: CalendarEventRow): Promise<CalendarEventDto> {
  const [attendees, reminders] = await Promise.all([
    attendeesFor(db, [row.id]),
    remindersFor(db, [row.id]),
  ]);
  return toDto({
    row,
    attendees: attendees.get(row.id) ?? [],
    reminderOffsets: reminders.get(row.id) ?? [],
  });
}

/** Validates attendee ids against the event scope; returns the final id list. */
async function validatedAttendees(
  db: Database,
  actorId: string,
  projectId: string | null,
  attendeeIds: string[],
): Promise<string[]> {
  if (!projectId) {
    if (attendeeIds.some((id) => id !== actorId)) {
      throw new AppError('validation_failed', 'Personal events can only include their creator', {
        field: 'attendeeIds',
      });
    }
    return attendeeIds;
  }
  if (attendeeIds.length === 0) return [];
  const rows = await db.all<{ user_id: string }>(
    sql`select user_id from project_members
        where project_id = ${projectId}
          and user_id in (${sql.join(
            attendeeIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
  );
  const members = new Set(rows.map((row) => row.user_id));
  const missing = attendeeIds.filter((id) => !members.has(id));
  if (missing.length > 0) {
    throw new AppError('validation_failed', 'Attendees must be project members', {
      field: 'attendeeIds',
      attendeeIds: missing,
    });
  }
  return attendeeIds;
}

function createdActivityPayload(
  title: string,
  startsAt: number,
  attendeeIds: string[],
): { title: string; startsAt: number; attendeeIds?: string[] } {
  return attendeeIds.length > 0 ? { title, startsAt, attendeeIds } : { title, startsAt };
}

export async function createEvent(
  env: Env,
  ctx: unknown,
  actor: Actor,
  input: CreateEventInput,
): Promise<CalendarEventDto> {
  const db = createDb(env.DB);
  const projectId = input.projectId ?? null;
  if (projectId) {
    const project = await accessibleProject(db, actor, projectId);
    assertProjectWritable(project);
  }

  const visibility = projectId ? input.visibility : 'private';
  const timezone = input.timezone ?? (await creatorTimezone(db, actor.id));
  const startsAtRaw = input.startsAt;
  const endsAtRaw = input.endsAt;
  const { startsAt, endsAt } = input.allDay
    ? normalizeAllDayRange(startsAtRaw, endsAtRaw, timezone)
    : { startsAt: startsAtRaw, endsAt: endsAtRaw };
  assertRange(startsAt, endsAt);

  const attendeeIds = await validatedAttendees(db, actor.id, projectId, input.attendeeIds);

  const now = Date.now();
  const row: CalendarEventRow = {
    id: ids.ulid(),
    projectId,
    visibility,
    title: input.title,
    description: input.description,
    location: input.location,
    meetingUrl: input.meetingUrl ?? null,
    startsAt,
    endsAt,
    allDay: input.allDay,
    timezone,
    status: 'scheduled',
    createdBy: actor.id,
    version: 1,
    createdAt: now,
    updatedAt: now,
    cancelledAt: null,
    deletedAt: null,
  };

  const activity =
    projectId && visibility === 'public'
      ? emitActivity(env, ctx, {
          type: 'event.created',
          actorId: actor.id,
          projectId,
          entityType: 'calendar_event',
          entityId: row.id,
          payload: createdActivityPayload(row.title, row.startsAt, attendeeIds),
        })
      : null;

  const statements: BatchItem<'sqlite'>[] = [db.insert(calendarEvents).values(row)];
  if (attendeeIds.length > 0) {
    statements.push(
      db
        .insert(calendarEventAttendees)
        .values(attendeeIds.map((userId) => ({ eventId: row.id, userId }))),
    );
  }
  if (input.reminderOffsets.length > 0) {
    statements.push(
      db
        .insert(calendarEventReminders)
        .values(input.reminderOffsets.map((offsetMinutes) => ({ eventId: row.id, offsetMinutes }))),
    );
  }
  if (activity) statements.push(activity.insert);
  await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  if (activity) await flushActivity(env, ctx, [activity.id]);

  return eventDto(db, row);
}

export async function getEvent(env: Env, actor: Actor, id: string): Promise<CalendarEventDto> {
  const db = createDb(env.DB);
  const { row } = await loadReadableEvent(db, actor, id);
  return eventDto(db, row);
}

export async function updateEvent(
  env: Env,
  ctx: unknown,
  actor: Actor,
  id: string,
  input: UpdateEventInput,
): Promise<CalendarEventDto> {
  const db = createDb(env.DB);
  const { row, hasAccess } = await loadReadableEvent(db, actor, id);
  assertCanEdit(actor, row, hasAccess);
  await writableProject(db, row.projectId);

  let visibility = row.visibility;
  if (input.visibility !== undefined && input.visibility !== row.visibility) {
    if (!canPublish(actor, scopedItem(row), input.visibility)) {
      throw new AppError('forbidden');
    }
    visibility = input.visibility;
  }

  const timezone = input.timezone ?? row.timezone;
  const allDay = input.allDay ?? row.allDay;
  const startsAtRaw = input.startsAt ?? row.startsAt;
  const endsAtRaw = input.endsAt ?? row.endsAt;
  const { startsAt, endsAt } = allDay
    ? normalizeAllDayRange(startsAtRaw, endsAtRaw, timezone)
    : { startsAt: startsAtRaw, endsAt: endsAtRaw };
  assertRange(startsAt, endsAt);

  const attendeeIds =
    input.attendeeIds === undefined
      ? null
      : await validatedAttendees(db, actor.id, row.projectId, input.attendeeIds);
  const currentAttendees = await attendeesFor(db, [id]);
  const currentAttendeeIds = (currentAttendees.get(id) ?? []).map((attendee) => attendee.id);
  const nextAttendeeIds = attendeeIds ?? currentAttendeeIds;
  const attendeeSetChanged =
    nextAttendeeIds.length !== currentAttendeeIds.length ||
    nextAttendeeIds.some((value) => !currentAttendeeIds.includes(value));
  const removedAttendeeIds = currentAttendeeIds.filter((value) => !nextAttendeeIds.includes(value));
  const addedAttendeeIds = nextAttendeeIds.filter((value) => !currentAttendeeIds.includes(value));

  const title = input.title ?? row.title;
  const description = input.description ?? row.description;
  const location = input.location ?? row.location;
  const meetingUrl = input.meetingUrl === undefined ? row.meetingUrl : input.meetingUrl;

  const notifiableChange =
    startsAt !== row.startsAt ||
    endsAt !== row.endsAt ||
    location !== row.location ||
    meetingUrl !== row.meetingUrl ||
    attendeeSetChanged;

  const now = Date.now();
  const updated = await db
    .update(calendarEvents)
    .set({
      title,
      description,
      location,
      meetingUrl,
      startsAt,
      endsAt,
      allDay,
      timezone,
      visibility,
      version: row.version + 1,
      updatedAt: now,
    })
    .where(
      and(
        eq(calendarEvents.id, id),
        eq(calendarEvents.version, input.version),
        isNull(calendarEvents.deletedAt),
      ),
    )
    .returning()
    .get();

  if (!updated) {
    const current = await readableEventRow(db, actor, id);
    if (!current) throw new AppError('not_found');
    throw new AppError('version_conflict', 'The event changed since you loaded it', {
      event: await eventDto(db, current),
    });
  }

  const statements: BatchItem<'sqlite'>[] = [];
  if (attendeeIds !== null) {
    if (removedAttendeeIds.length > 0) {
      statements.push(
        db
          .delete(calendarEventAttendees)
          .where(
            and(
              eq(calendarEventAttendees.eventId, id),
              inArray(calendarEventAttendees.userId, removedAttendeeIds),
            ),
          ),
      );
    }
    if (addedAttendeeIds.length > 0) {
      statements.push(
        db
          .insert(calendarEventAttendees)
          .values(addedAttendeeIds.map((userId) => ({ eventId: id, userId }))),
      );
    }
  }
  if (input.reminderOffsets !== undefined) {
    const nextOffsets = input.reminderOffsets;
    const currentReminders = await remindersFor(db, [id]);
    const currentOffsets = currentReminders.get(id) ?? [];
    const removedOffsets = currentOffsets.filter((value) => !nextOffsets.includes(value));
    const addedOffsets = nextOffsets.filter((value) => !currentOffsets.includes(value));
    if (removedOffsets.length > 0) {
      statements.push(
        db
          .delete(calendarEventReminders)
          .where(
            and(
              eq(calendarEventReminders.eventId, id),
              inArray(calendarEventReminders.offsetMinutes, removedOffsets),
            ),
          ),
      );
    }
    if (addedOffsets.length > 0) {
      statements.push(
        db
          .insert(calendarEventReminders)
          .values(addedOffsets.map((offsetMinutes) => ({ eventId: id, offsetMinutes }))),
      );
    }
  }

  let activity: PreparedActivity | null = null;
  if (row.projectId && visibility === 'public' && notifiableChange) {
    activity = emitActivity(env, ctx, {
      type: 'event.updated',
      actorId: actor.id,
      projectId: row.projectId,
      entityType: 'calendar_event',
      entityId: id,
      payload: {
        ...createdActivityPayload(updated.title, updated.startsAt, nextAttendeeIds),
        ...(addedAttendeeIds.length > 0 ? { addedAttendeeIds } : {}),
      },
    });
    statements.push(activity.insert);
  }

  if (statements.length > 0) {
    await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  }
  if (activity) await flushActivity(env, ctx, [activity.id]);
  return eventDto(db, updated);
}

export async function cancelEvent(
  env: Env,
  ctx: unknown,
  actor: Actor,
  id: string,
): Promise<CalendarEventDto> {
  const db = createDb(env.DB);
  const { row, hasAccess } = await loadReadableEvent(db, actor, id);
  assertCanEdit(actor, row, hasAccess);
  await writableProject(db, row.projectId);
  if (row.status === 'cancelled') return eventDto(db, row);

  const now = Date.now();
  const cancelled = await db
    .update(calendarEvents)
    .set({
      status: 'cancelled',
      cancelledAt: now,
      updatedAt: now,
      version: row.version + 1,
    })
    .where(and(eq(calendarEvents.id, id), eq(calendarEvents.status, 'scheduled')))
    .returning()
    .get();
  const current = cancelled ?? (await readableEventRow(db, actor, id));
  if (!current) throw new AppError('not_found');

  if (cancelled && row.projectId && row.visibility === 'public') {
    const attendees = await attendeesFor(db, [id]);
    const attendeeIds = (attendees.get(id) ?? []).map((attendee) => attendee.id);
    const activity = emitActivity(env, ctx, {
      type: 'event.cancelled',
      actorId: actor.id,
      projectId: row.projectId,
      entityType: 'calendar_event',
      entityId: id,
      payload: createdActivityPayload(cancelled.title, cancelled.startsAt, attendeeIds),
    });
    await db.batch([activity.insert]);
    await flushActivity(env, ctx, [activity.id]);
  }
  return eventDto(db, current);
}

export async function deleteEvent(env: Env, actor: Actor, id: string): Promise<void> {
  const db = createDb(env.DB);
  const { row, hasAccess } = await loadReadableEvent(db, actor, id);
  if (!canDelete(actor, scopedItem(row), hasAccess)) {
    throw new AppError('forbidden');
  }
  await writableProject(db, row.projectId);
  const now = Date.now();
  await db
    .update(calendarEvents)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(calendarEvents.id, id), isNull(calendarEvents.deletedAt)))
    .run();
}

export async function respondToEvent(
  env: Env,
  actor: Actor,
  id: string,
  response: CalendarResponse,
): Promise<CalendarEventDto> {
  const db = createDb(env.DB);
  const { row } = await loadReadableEvent(db, actor, id);
  await writableProject(db, row.projectId);
  const attendee = await db
    .select()
    .from(calendarEventAttendees)
    .where(and(eq(calendarEventAttendees.eventId, id), eq(calendarEventAttendees.userId, actor.id)))
    .get();
  if (!attendee) throw new AppError('forbidden');

  await db
    .update(calendarEventAttendees)
    .set({
      response,
      respondedAt: response === 'pending' ? null : Date.now(),
    })
    .where(and(eq(calendarEventAttendees.eventId, id), eq(calendarEventAttendees.userId, actor.id)))
    .run();
  return eventDto(db, row);
}

async function listEvents(
  db: Database,
  actor: Actor,
  query: CalendarQuery,
): Promise<CalendarEventRow[]> {
  const conditions: SQL[] = [
    scopedReadSql(actor.id, isAdmin(actor), {
      projectId: sql`calendar_events.project_id`,
      visibility: sql`calendar_events.visibility`,
      createdBy: sql`calendar_events.created_by`,
      deletedAt: sql`calendar_events.deleted_at`,
    }),
    sql`calendar_events.starts_at <= ${query.to}`,
    sql`calendar_events.ends_at >= ${query.from}`,
  ];
  if (query.projectId) conditions.push(sql`calendar_events.project_id = ${query.projectId}`);
  return db
    .select()
    .from(calendarEvents)
    .where(and(...conditions))
    .orderBy(asc(calendarEvents.startsAt), asc(calendarEvents.id));
}

async function milestoneOverlays(
  db: Database,
  actor: Actor,
  query: CalendarQuery,
): Promise<OverlayItemDto[]> {
  const conditions: SQL[] = [
    sql`milestones.deleted_at is null`,
    sql`milestones.due_date is not null`,
    sql`milestones.due_date >= ${formatDateOnly(query.from)}`,
    sql`milestones.due_date <= ${formatDateOnly(query.to)}`,
    projectAccessSql(actor.id, isAdmin(actor), sql`milestones.project_id`),
  ];
  if (query.projectId) conditions.push(sql`milestones.project_id = ${query.projectId}`);
  const rows = await db.all<{
    id: string;
    title: string;
    due_date: string;
    project_id: string;
  }>(
    sql`select id, title, due_date, project_id from milestones
        where ${sql.join(conditions, sql` and `)}
        order by due_date asc, id asc`,
  );
  return rows.map((row) => ({
    kind: 'milestone',
    id: row.id,
    title: row.title,
    date: row.due_date,
    projectId: row.project_id,
  }));
}

async function taskOverlays(
  db: Database,
  actor: Actor,
  query: CalendarQuery,
): Promise<OverlayItemDto[]> {
  const conditions: SQL[] = [
    scopedReadSql(actor.id, isAdmin(actor), {
      projectId: sql`tasks.project_id`,
      visibility: sql`tasks.visibility`,
      createdBy: sql`tasks.created_by`,
      deletedAt: sql`tasks.deleted_at`,
    }),
    sql`tasks.due_date is not null`,
    sql`tasks.due_date >= ${formatDateOnly(query.from)}`,
    sql`tasks.due_date <= ${formatDateOnly(query.to)}`,
    sql`(tasks.assignee_id = ${actor.id} or tasks.created_by = ${actor.id})`,
  ];
  if (query.projectId) conditions.push(sql`tasks.project_id = ${query.projectId}`);
  const rows = await db.all<{
    id: string;
    title: string;
    due_date: string;
    project_id: string | null;
  }>(
    sql`select id, title, due_date, project_id from tasks
        where ${sql.join(conditions, sql` and `)}
        order by due_date asc, id asc`,
  );
  return rows.map((row) => ({
    kind: 'task',
    id: row.id,
    title: row.title,
    date: row.due_date,
    projectId: row.project_id,
  }));
}

export async function getCalendarRange(
  env: Env,
  actor: Actor,
  query: CalendarQuery,
): Promise<CalendarRangeDto> {
  const db = createDb(env.DB);
  if (query.projectId) await accessibleProject(db, actor, query.projectId);

  const includeEvents = query.include.includes('events');
  const includeMilestones = query.include.includes('milestones');
  const includeTasks = query.include.includes('tasks');

  const [rows, milestoneItems, taskItems] = await Promise.all([
    includeEvents ? listEvents(db, actor, query) : Promise.resolve([]),
    includeMilestones ? milestoneOverlays(db, actor, query) : Promise.resolve([]),
    includeTasks ? taskOverlays(db, actor, query) : Promise.resolve([]),
  ]);

  const eventIds = rows.map((row) => row.id);
  const [attendees, reminders] = await Promise.all([
    attendeesFor(db, eventIds),
    remindersFor(db, eventIds),
  ]);
  const events = rows.map((row) =>
    toDto({
      row,
      attendees: attendees.get(row.id) ?? [],
      reminderOffsets: reminders.get(row.id) ?? [],
    }),
  );
  return { events, overlays: [...milestoneItems, ...taskItems] };
}
