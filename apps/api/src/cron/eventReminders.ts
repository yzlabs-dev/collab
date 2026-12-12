import { and, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb } from '../db/client';
import {
  calendarEventAttendees,
  calendarEventReminders,
  calendarEvents,
  calendarReminderDispatches,
  type CalendarEventRow,
} from '../db/schema';
import type { Env } from '../env';
import { emitActivity, flushActivity } from '../services/activity';

const MINUTE_MS = 60 * 1000;
const REMINDER_WINDOW_MS = 7 * 24 * 60 * MINUTE_MS;

interface AttendeeState {
  userId: string;
  response: 'pending' | 'accepted' | 'declined';
}

/**
 * Attendees who should be reminded: everyone who has not declined. Personal
 * events have no project audience, so their creator is the implicit attendee
 * (§7.2; the calendar API only allows the creator on personal events).
 */
function reminderRecipients(event: CalendarEventRow, attendees: AttendeeState[]): string[] {
  if (event.projectId === null) {
    const creator = attendees.find((attendee) => attendee.userId === event.createdBy);
    return creator?.response === 'declined' ? [] : [event.createdBy];
  }
  return attendees
    .filter((attendee) => attendee.response !== 'declined')
    .map((attendee) => attendee.userId);
}

function dispatchKey(
  eventId: string,
  userId: string,
  offsetMinutes: number,
  startsAt: number,
): string {
  return [eventId, userId, offsetMinutes, startsAt].join('\u0000');
}

/**
 * Per-minute calendar reminder dispatch (`NOTIFICATIONS_AND_EVENTS.md` §7.2).
 *
 * For every scheduled event starting in the next seven days, each configured
 * offset that is due (`starts_at - offset*60000 <= now < starts_at`) sends one
 * `event.reminder` per attendee who has not declined, guarded by a
 * `calendar_reminder_dispatches` row keyed by the starts_at snapshot. Repeated
 * runs therefore never double-send, late offsets (cron downtime) still fire
 * once before the event starts, and changing `starts_at` re-arms reminders.
 *
 * Returns the number of reminders dispatched by this run.
 */
export async function dispatchEventReminders(env: Env, now = Date.now()): Promise<number> {
  const db = createDb(env.DB);
  const events = await db
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.status, 'scheduled'),
        isNull(calendarEvents.deletedAt),
        gt(calendarEvents.startsAt, now),
        lte(calendarEvents.startsAt, now + REMINDER_WINDOW_MS),
      ),
    );

  if (events.length === 0) return 0;

  const eventIds = events.map((event) => event.id);
  const [reminderRows, attendeeRows, dispatchRows] = await Promise.all([
    db
      .select({
        eventId: calendarEventReminders.eventId,
        offsetMinutes: calendarEventReminders.offsetMinutes,
      })
      .from(calendarEventReminders)
      .where(inArray(calendarEventReminders.eventId, eventIds)),
    db
      .select({
        eventId: calendarEventAttendees.eventId,
        userId: calendarEventAttendees.userId,
        response: calendarEventAttendees.response,
      })
      .from(calendarEventAttendees)
      .where(inArray(calendarEventAttendees.eventId, eventIds)),
    db
      .select()
      .from(calendarReminderDispatches)
      .where(inArray(calendarReminderDispatches.eventId, eventIds)),
  ]);

  const offsetsByEvent = new Map<string, number[]>();
  for (const row of reminderRows) {
    const offsets = offsetsByEvent.get(row.eventId) ?? [];
    offsets.push(row.offsetMinutes);
    offsetsByEvent.set(row.eventId, offsets);
  }
  const attendeesByEvent = new Map<string, AttendeeState[]>();
  for (const row of attendeeRows) {
    const attendees = attendeesByEvent.get(row.eventId) ?? [];
    attendees.push({ userId: row.userId, response: row.response });
    attendeesByEvent.set(row.eventId, attendees);
  }
  const dispatched = new Set(
    dispatchRows.map((row) =>
      dispatchKey(row.eventId, row.userId, row.offsetMinutes, row.startsAtSnapshot),
    ),
  );

  let count = 0;
  for (const event of events) {
    const offsets = (offsetsByEvent.get(event.id) ?? []).filter(
      (offset) => event.startsAt - offset * MINUTE_MS <= now,
    );
    if (offsets.length === 0) continue;
    const recipients = reminderRecipients(event, attendeesByEvent.get(event.id) ?? []);
    if (recipients.length === 0) continue;

    const statements: BatchItem<'sqlite'>[] = [];
    const activityIds: string[] = [];
    for (const offset of offsets) {
      for (const userId of recipients) {
        const key = dispatchKey(event.id, userId, offset, event.startsAt);
        if (dispatched.has(key)) continue;
        dispatched.add(key);

        statements.push(
          db
            .insert(calendarReminderDispatches)
            .values({
              eventId: event.id,
              userId,
              offsetMinutes: offset,
              startsAtSnapshot: event.startsAt,
              sentAt: now,
            })
            .onConflictDoNothing(),
        );
        const activity = emitActivity(env, undefined, {
          type: 'event.reminder',
          audience: 'user',
          audienceUserId: userId,
          projectId: event.projectId,
          entityType: 'calendar_event',
          entityId: event.id,
          payload: { offsetMinutes: offset, startsAt: event.startsAt },
        });
        statements.push(activity.insert);
        activityIds.push(activity.id);
        count += 1;
      }
    }

    if (statements.length > 0) {
      await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
      await flushActivity(env, undefined, activityIds);
    }
  }

  return count;
}
