import { defaultPrefs, type ActivityEventType, type NotificationType } from '@collab/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../../db/client';
import {
  calendarEventAttendees,
  calendarEvents,
  channelMembers,
  channels,
  invites,
  messageMentions,
  messages,
  milestones,
  projects,
  projectMembers,
  taskComments,
  tasks,
  users,
} from '../../db/schema';

/**
 * The activity-event fields recipient rules read. Structurally compatible
 * with the queue handler's record, without importing it (avoids a cycle).
 */
export interface NotificationActivityEvent {
  id: string;
  type: string;
  actorId: string | null;
  projectId: string | null;
  entityType: string;
  entityId: string;
  audience: 'project' | 'user' | 'admins';
  audienceUserId: string | null;
  payload: Record<string, unknown>;
  createdAt: number;
}

/** One candidate notification before access, preference and mute checks. */
export interface NotificationDraft {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  /** In-app deep-link path (`NOTIFICATIONS_AND_EVENTS.md` §10). */
  url: string;
  dedupeKey: string;
  critical: boolean;
  projectId: string | null;
  entityType: string;
  entityId: string;
  actorId: string | null;
  /** DM channel, used by the pipeline to collapse unread DMs. */
  channelId?: string;
  /** Channel-muted `@all` mention: suppress push only (`REALTIME_CHAT.md` §5). */
  pushSuppressed?: boolean;
}

export interface NotificationRuleContext {
  db: Database;
  event: NotificationActivityEvent;
}

/**
 * A recipient resolver: a pure function of the activity event and current DB
 * state. It returns one draft per candidate; the pipeline applies the ordered
 * recipient checks from §4.
 */
export type NotificationRule = (context: NotificationRuleContext) => Promise<NotificationDraft[]>;

export const MAX_BODY_CHARS = 140;

export function truncateBody(value: string, max = MAX_BODY_CHARS): string {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

function payloadString(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function payloadStringArray(payload: Record<string, unknown>, key: string): string[] {
  const value = payload[key];
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string'))];
}

async function actorName(db: Database, actorId: string | null): Promise<string> {
  if (!actorId) return 'Someone';
  const row = await db.select({ name: users.name }).from(users).where(eq(users.id, actorId)).get();
  return row?.name?.trim() || 'Someone';
}

function taskUrl(task: { id: string; projectId: string | null }): string {
  return task.projectId ? `/projects/${task.projectId}/tasks/${task.id}` : `/me/tasks/${task.id}`;
}

function uniqueUserIds(ids: (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))];
}

function draft(
  base: Omit<NotificationDraft, 'critical'> & { critical?: boolean },
): NotificationDraft {
  return {
    ...base,
    critical: base.critical ?? defaultPrefs[base.type].critical,
  };
}

/** `message.mention`: direct mentions plus `@all` expansion for one message. */
async function resolveMessageMention({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const messageId = payloadString(event.payload, 'messageId') ?? event.entityId;
  const message = await db.select().from(messages).where(eq(messages.id, messageId)).get();
  if (!message || message.deletedAt !== null) return [];

  const channel = await db.select().from(channels).where(eq(channels.id, message.channelId)).get();
  if (!channel || channel.deletedAt !== null) return [];

  const mentionRows = await db
    .select({ targetType: messageMentions.targetType, targetId: messageMentions.targetId })
    .from(messageMentions)
    .where(eq(messageMentions.messageId, messageId));
  const direct = mentionRows.filter((row) => row.targetType === 'user').map((row) => row.targetId);
  const mentionsAll = mentionRows.some((row) => row.targetType === 'all');

  let recipients: string[];
  let memberRows: { userId: string; muted: number }[] = [];
  if (event.audienceUserId) {
    recipients = [event.audienceUserId];
  } else if (mentionsAll) {
    memberRows = await db
      .select({ userId: channelMembers.userId, muted: channelMembers.muted })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, channel.id));
    recipients = uniqueUserIds([...direct, ...memberRows.map((row) => row.userId)]);
  } else {
    recipients = uniqueUserIds(direct);
  }
  recipients = recipients.filter((id) => id !== message.authorId);
  if (recipients.length === 0) return [];

  if (mentionsAll && memberRows.length === 0) {
    memberRows = await db
      .select({ userId: channelMembers.userId, muted: channelMembers.muted })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, channel.id));
  }
  const mutedMembers = new Set(
    memberRows.filter((row) => row.muted === 1).map((row) => row.userId),
  );
  const directMentions = new Set(direct);
  const name = await actorName(db, message.authorId);
  const preview = truncateBody(message.body);

  return recipients.map((userId) =>
    draft({
      userId,
      type: 'mention',
      title: `${name} mentioned you`,
      body: preview || (channel.name ? `In #${channel.name}` : 'In a channel'),
      url: `/chat/${channel.id}?around=${message.id}`,
      dedupeKey: `mention:${message.id}`,
      projectId: channel.projectId,
      entityType: 'message',
      entityId: message.id,
      actorId: message.authorId,
      // A muted channel suppresses @all push only; direct mentions still push.
      pushSuppressed: mentionsAll && !directMentions.has(userId) && mutedMembers.has(userId),
    }),
  );
}

/** `task.commented`: mention notifications plus author/assignee notifications. */
async function resolveTaskCommented({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const commentId = payloadString(event.payload, 'commentId') ?? event.entityId;
  const comment = await db
    .select()
    .from(taskComments)
    .where(and(eq(taskComments.id, commentId), isNull(taskComments.deletedAt)))
    .get();
  if (!comment) return [];
  const task = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, comment.taskId), isNull(tasks.deletedAt)))
    .get();
  if (!task) return [];

  const name = await actorName(db, comment.authorId);
  const mentioned = payloadStringArray(event.payload, 'mentions');
  const drafts: NotificationDraft[] = [];

  for (const userId of mentioned) {
    drafts.push(
      draft({
        userId,
        type: 'mention',
        title: `${name} mentioned you in a comment`,
        body: truncateBody(comment.body) || task.title,
        url: taskUrl(task),
        dedupeKey: `mention:${comment.id}`,
        projectId: task.projectId,
        entityType: 'task',
        entityId: task.id,
        actorId: comment.authorId,
      }),
    );
  }

  const mentionSet = new Set(mentioned);
  const recipients = uniqueUserIds([task.createdBy, task.assigneeId]).filter(
    (userId) => !mentionSet.has(userId),
  );
  for (const userId of recipients) {
    drafts.push(
      draft({
        userId,
        type: 'task.commented',
        title: `${name} commented on a task`,
        body: task.title,
        url: taskUrl(task),
        dedupeKey: `task.commented:${comment.id}`,
        projectId: task.projectId,
        entityType: 'task',
        entityId: task.id,
        actorId: comment.authorId,
      }),
    );
  }
  return drafts;
}

/** `dm.message`: the other DM participant. */
async function resolveDmMessage({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const messageId = payloadString(event.payload, 'messageId') ?? event.entityId;
  const message = await db.select().from(messages).where(eq(messages.id, messageId)).get();
  if (!message || message.deletedAt !== null) return [];

  const channel = await db.select().from(channels).where(eq(channels.id, message.channelId)).get();
  if (!channel || channel.deletedAt !== null || channel.kind !== 'dm') return [];

  let recipient = event.audienceUserId;
  if (!recipient) {
    const other = await db
      .select({ userId: channelMembers.userId })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, channel.id));
    recipient = other.map((row) => row.userId).find((id) => id !== message.authorId) ?? null;
  }
  if (!recipient) return [];

  return [
    draft({
      userId: recipient,
      type: 'dm',
      title: await actorName(db, message.authorId),
      body: truncateBody(message.body) || 'Sent you a direct message',
      url: `/chat/${channel.id}?around=${message.id}`,
      dedupeKey: `dm:${message.id}`,
      projectId: channel.projectId,
      entityType: 'message',
      entityId: message.id,
      actorId: message.authorId,
      channelId: channel.id,
    }),
  ];
}

async function loadTask(db: Database, id: string) {
  return db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, id), isNull(tasks.deletedAt)))
    .get();
}

/** `task.assigned`: the new assignee. */
async function resolveTaskAssigned({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const assigneeId = payloadString(event.payload, 'assigneeId');
  if (!assigneeId) return [];
  const task = await loadTask(db, event.entityId);
  if (!task) return [];

  return [
    draft({
      userId: assigneeId,
      type: 'task.assigned',
      title: 'You were assigned a task',
      body: task.title,
      url: taskUrl(task),
      dedupeKey: `task.assigned:${task.id}:${assigneeId}:${task.version}`,
      projectId: task.projectId,
      entityType: 'task',
      entityId: task.id,
      actorId: event.actorId,
    }),
  ];
}

/** `task.status_changed`: author and assignee. */
async function resolveTaskStatusChanged({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const task = await loadTask(db, event.entityId);
  if (!task) return [];
  const to = payloadString(event.payload, 'to') ?? task.status;
  const name = await actorName(db, event.actorId);

  return uniqueUserIds([task.createdBy, task.assigneeId]).map((userId) =>
    draft({
      userId,
      type: 'task.status_changed',
      title: 'Task status changed',
      body: `${name} moved “${task.title}” to ${to.replaceAll('_', ' ')}`,
      url: taskUrl(task),
      dedupeKey: `task.status_changed:${task.id}:${task.version}`,
      projectId: task.projectId,
      entityType: 'task',
      entityId: task.id,
      actorId: event.actorId,
    }),
  );
}

/** `milestone.completed`: every project member. */
async function resolveMilestoneCompleted({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const milestone = await db
    .select()
    .from(milestones)
    .where(and(eq(milestones.id, event.entityId), isNull(milestones.deletedAt)))
    .get();
  if (!milestone) return [];

  const members = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(eq(projectMembers.projectId, milestone.projectId));
  const name = await actorName(db, event.actorId);
  const title = payloadString(event.payload, 'title') ?? milestone.title;

  return members.map(({ userId }) =>
    draft({
      userId,
      type: 'milestone.completed',
      title: `${name} completed a milestone`,
      body: title,
      url: `/projects/${milestone.projectId}/milestones`,
      dedupeKey: `milestone.completed:${milestone.id}`,
      projectId: milestone.projectId,
      entityType: 'milestone',
      entityId: milestone.id,
      actorId: event.actorId,
    }),
  );
}

/** `project.member_added`: the added user. */
async function resolveProjectMemberAdded({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const userId = payloadString(event.payload, 'userId');
  if (!userId) return [];
  const project = await db.select().from(projects).where(eq(projects.id, event.entityId)).get();
  if (!project) return [];

  return [
    draft({
      userId,
      type: 'project.member_added',
      title: 'You were added to a project',
      body: project.name,
      url: `/projects/${project.id}`,
      dedupeKey: `project.member_added:${project.id}:${userId}`,
      projectId: project.id,
      entityType: 'project',
      entityId: project.id,
      actorId: event.actorId,
    }),
  ];
}

type CalendarKind = 'invited' | 'updated' | 'cancelled';

async function resolveCalendarEvent(
  context: NotificationRuleContext,
  kind: CalendarKind,
): Promise<NotificationDraft[]> {
  const { db, event } = context;
  const row = await db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, event.entityId), isNull(calendarEvents.deletedAt)))
    .get();
  if (!row) return [];

  const attendees = await db
    .select({ userId: calendarEventAttendees.userId })
    .from(calendarEventAttendees)
    .where(eq(calendarEventAttendees.eventId, row.id));
  const recipients = uniqueUserIds([
    ...attendees.map((attendee) => attendee.userId),
    ...payloadStringArray(event.payload, 'attendeeIds'),
  ]).filter((userId) => userId !== row.createdBy);

  const title =
    kind === 'invited'
      ? 'Calendar invite'
      : kind === 'updated'
        ? 'Event updated'
        : 'Event cancelled';
  return recipients.map((userId) =>
    draft({
      userId,
      type: `event.${kind}`,
      title,
      body: row.title,
      url: `/calendar?event=${row.id}`,
      dedupeKey: `event.${kind}:${row.id}:${row.version}`,
      projectId: row.projectId,
      entityType: 'calendar_event',
      entityId: row.id,
      actorId: event.actorId,
    }),
  );
}

/** `event.reminder`: one event per attendee, addressed to that attendee. */
async function resolveEventReminder({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const userId = event.audienceUserId;
  if (!userId) return [];
  const row = await db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, event.entityId), isNull(calendarEvents.deletedAt)))
    .get();
  if (!row) return [];
  const offset = event.payload.offsetMinutes;
  const offsetMinutes = typeof offset === 'number' ? offset : 0;

  return [
    draft({
      userId,
      type: 'event.reminder',
      title: 'Event reminder',
      body: row.title,
      url: `/calendar?event=${row.id}`,
      dedupeKey: `event.reminder:${row.id}:${offsetMinutes}:${row.startsAt}`,
      projectId: row.projectId,
      entityType: 'calendar_event',
      entityId: row.id,
      actorId: null,
    }),
  ];
}

/** `reminder.due`: the reminder owner. */
async function resolveReminderDue({
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const userId = event.audienceUserId;
  if (!userId) return [];
  return [
    draft({
      userId,
      type: 'reminder.due',
      title: 'Reminder',
      body: 'You asked to be reminded',
      url: '/me/reminders',
      dedupeKey: `reminder.due:${event.entityId}`,
      projectId: null,
      entityType: 'reminder',
      entityId: event.entityId,
      actorId: null,
    }),
  ];
}

/** `invite.accepted`: the admin who sent the invite. */
async function resolveInviteAccepted({
  db,
  event,
}: NotificationRuleContext): Promise<NotificationDraft[]> {
  const invite = await db.select().from(invites).where(eq(invites.id, event.entityId)).get();
  if (!invite) return [];
  return [
    draft({
      userId: invite.invitedBy,
      type: 'invite.accepted',
      title: 'Invite accepted',
      body: 'An invited teammate accepted their invite.',
      url: '/admin/members',
      dedupeKey: `invite.accepted:${invite.id}`,
      projectId: null,
      entityType: 'invite',
      entityId: invite.id,
      actorId: event.actorId,
    }),
  ];
}

/**
 * Registry for every §4 type. Activity types without an entry (feed-only
 * events) produce no notifications.
 */
export const notificationRules: Partial<Record<ActivityEventType, NotificationRule>> = {
  'message.mention': resolveMessageMention,
  'task.commented': resolveTaskCommented,
  'dm.message': resolveDmMessage,
  'task.assigned': resolveTaskAssigned,
  'task.status_changed': resolveTaskStatusChanged,
  'milestone.completed': resolveMilestoneCompleted,
  'project.member_added': resolveProjectMemberAdded,
  'event.created': (context) => resolveCalendarEvent(context, 'invited'),
  'event.updated': (context) => resolveCalendarEvent(context, 'updated'),
  'event.cancelled': (context) => resolveCalendarEvent(context, 'cancelled'),
  'event.reminder': resolveEventReminder,
  'reminder.due': resolveReminderDue,
  'invite.accepted': resolveInviteAccepted,
};

/** Resolves candidate drafts for one activity event; unknown types yield none. */
export async function resolveNotificationDrafts(
  context: NotificationRuleContext,
): Promise<NotificationDraft[]> {
  const rule = notificationRules[context.event.type as ActivityEventType];
  if (!rule) return [];
  return rule(context);
}

/** Type guard used by tests to assert the registry covers a type set. */
export function hasNotificationRule(type: string): boolean {
  return type in notificationRules;
}
