import { defaultPrefs, type ActivityEventType } from '@collab/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../../../db/client';
import { calendarEventAttendees, calendarEvents } from '../../../db/schema';
import type { NotificationDraft, NotificationRule, NotificationRuleContext } from '../rules';

type CalendarKind = 'invited' | 'updated' | 'cancelled';

function payloadString(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function payloadStringArray(payload: Record<string, unknown>, key: string): string[] {
  const value = payload[key];
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string'))];
}

function payloadNumber(payload: Record<string, unknown>, key: string): number | null {
  const value = payload[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function uniqueUserIds(ids: (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))];
}

function draft(base: Omit<NotificationDraft, 'critical'>): NotificationDraft {
  return { ...base, critical: defaultPrefs[base.type].critical };
}

async function loadEvent(db: Database, id: string) {
  return db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, id), isNull(calendarEvents.deletedAt)))
    .get();
}

async function attendeeIds(db: Database, eventId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: calendarEventAttendees.userId })
    .from(calendarEventAttendees)
    .where(eq(calendarEventAttendees.eventId, eventId));
  return uniqueUserIds(rows.map((row) => row.userId));
}

/** "15 minutes", "1 hour", "1 hour 30 minutes", "1 day". */
export function formatReminderOffset(offsetMinutes: number): string {
  const total = Math.max(0, Math.floor(offsetMinutes));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  const parts: string[] = [];
  const plural = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`;
  if (days > 0) parts.push(plural(days, 'day'));
  if (hours > 0) parts.push(plural(hours, 'hour'));
  if (minutes > 0) parts.push(plural(minutes, 'minute'));
  return parts.length > 0 ? parts.join(' ') : '0 minutes';
}

export function eventReminderTitle(offsetMinutes: number, title: string): string {
  if (offsetMinutes <= 0) return `Starting now: ${title}`;
  return `Starts in ${formatReminderOffset(offsetMinutes)}: ${title}`;
}

/**
 * `event.created`, `event.updated`, `event.cancelled`
 * (`NOTIFICATIONS_AND_EVENTS.md` §4, §7.3). Recipients are the event's current
 * attendees: the creator is excluded from invites, the actor from all three.
 * Updates split newly added attendees into `event.invited`; removed attendees
 * are no longer in the attendee table and get nothing.
 */
async function resolveEventChange(
  { db, event }: NotificationRuleContext,
  kind: CalendarKind,
): Promise<NotificationDraft[]> {
  const row = await loadEvent(db, event.entityId);
  if (!row) return [];

  const attendeeList = await attendeeIds(db, row.id);
  const added =
    kind === 'updated'
      ? new Set(
          payloadStringArray(event.payload, 'addedAttendeeIds').filter((id) =>
            attendeeList.includes(id),
          ),
        )
      : new Set<string>();

  const recipients = attendeeList.filter((userId) => {
    if (userId === event.actorId) return false;
    if (kind === 'invited') return userId !== row.createdBy;
    return true;
  });

  const invited = kind === 'updated' ? recipients.filter((id) => added.has(id)) : [];
  const changed = kind === 'updated' ? recipients.filter((id) => !added.has(id)) : [];

  const body = payloadString(event.payload, 'title') ?? row.title;
  const base = {
    userId: '',
    body,
    url: `/calendar?event=${row.id}`,
    projectId: row.projectId,
    entityType: 'calendar_event',
    entityId: row.id,
    actorId: event.actorId,
  };

  const invitedIds = kind === 'invited' ? recipients : invited;
  const changedIds = kind === 'cancelled' ? recipients : changed;
  const drafts: NotificationDraft[] = [];
  for (const userId of invitedIds) {
    drafts.push(
      draft({
        ...base,
        userId,
        type: 'event.invited',
        title: 'Calendar invite',
        dedupeKey: `event.invited:${row.id}:${row.version}`,
      }),
    );
  }
  for (const userId of changedIds) {
    const type = kind === 'cancelled' ? 'event.cancelled' : 'event.updated';
    drafts.push(
      draft({
        ...base,
        userId,
        type,
        title: kind === 'cancelled' ? 'Event cancelled' : 'Event updated',
        dedupeKey: `${type}:${row.id}:${row.version}`,
      }),
    );
  }
  return drafts;
}

/** `event.reminder`: the cron emits one user-audience event per attendee. */
async function resolveEventReminder({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const userId = event.audienceUserId;
  if (!userId) return [];
  const row = await loadEvent(db, event.entityId);
  if (!row || row.status !== 'scheduled') return [];

  const offset = payloadNumber(event.payload, 'offsetMinutes') ?? 0;
  const startsAt = payloadNumber(event.payload, 'startsAt') ?? row.startsAt;

  return [
    draft({
      userId,
      type: 'event.reminder',
      title: eventReminderTitle(offset, row.title),
      body: row.title,
      url: `/calendar?event=${row.id}`,
      dedupeKey: `event.reminder:${row.id}:${offset}:${startsAt}`,
      projectId: row.projectId,
      entityType: 'calendar_event',
      entityId: row.id,
      actorId: null,
    }),
  ];
}

export const eventNotificationRules: Partial<Record<ActivityEventType, NotificationRule>> = {
  'event.created': (context) => resolveEventChange(context, 'invited'),
  'event.updated': (context) => resolveEventChange(context, 'updated'),
  'event.cancelled': (context) => resolveEventChange(context, 'cancelled'),
  'event.reminder': resolveEventReminder,
};
