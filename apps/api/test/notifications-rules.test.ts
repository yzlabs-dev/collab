import {
  MUTE_EXEMPT_NOTIFICATION_TYPES,
  NOTIFICATION_TYPES,
  createIdGenerator,
  defaultPrefs,
  type NotificationDto,
  type NotificationType,
} from '@collab/shared';
import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import {
  calendarEventAttendees,
  calendarEvents,
  channelMembers,
  channels,
  invites,
  messageMentions,
  messages,
  milestones,
  notifications,
  notificationPreferences,
  projectMembers,
  projects,
  projectMutes,
  reminders,
  taskComments,
  tasks,
  users,
  type UserRow,
} from '../src/db/schema';
import type { Env } from '../src/env';
import {
  hasNotificationRule,
  notificationRules,
  processNotificationEvent,
  type NotificationActivityEvent,
  type NotificationProcessResult,
  type PushCandidate,
} from '../src/services/notifications';
import { makeUser } from './factories';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const ids = createIdGenerator();
const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);
const ESCALATION_MS = 10 * 60 * 1000;

let run = 0;

interface Fixture {
  admin: UserRow;
  actor: UserRow;
  member: UserRow;
  outsider: UserRow;
  projectId: string;
}

async function fixture(): Promise<Fixture> {
  run += 1;
  const admin = await makeUser(db, { role: 'admin', name: `Admin ${run}` });
  const actor = await makeUser(db, { name: `Actor ${run}` });
  const member = await makeUser(db, { name: `Member ${run}` });
  const outsider = await makeUser(db, { name: `Outsider ${run}` });
  const projectId = ids.ulid();
  await db.insert(projects).values({
    id: projectId,
    name: `Project ${run}`,
    description: '',
    createdBy: admin.id,
    createdAt: NOW,
    updatedAt: NOW,
  });
  await db.insert(projectMembers).values([
    { projectId, userId: actor.id, addedBy: admin.id, addedAt: NOW },
    { projectId, userId: member.id, addedBy: admin.id, addedAt: NOW },
  ]);
  return { admin, actor, member, outsider, projectId };
}

async function seedTask(
  projectId: string,
  createdBy: string,
  assigneeId: string | null,
  overrides: { title?: string; visibility?: 'private' | 'public'; version?: number } = {},
) {
  const id = ids.ulid();
  await db.insert(tasks).values({
    id,
    projectId,
    title: overrides.title ?? 'Task title',
    description: '',
    status: 'todo',
    priority: 'medium',
    assigneeId,
    dueDate: null,
    position: ids.ulid(),
    visibility: overrides.visibility ?? 'public',
    createdBy,
    version: overrides.version ?? 3,
    createdAt: NOW,
    updatedAt: NOW,
    completedAt: null,
    deletedAt: null,
  });
  return (await db.select().from(tasks).where(eq(tasks.id, id)).get())!;
}

async function seedComment(taskId: string, authorId: string, body: string) {
  const id = ids.ulid();
  await db.insert(taskComments).values({
    id,
    taskId,
    authorId,
    body,
    createdAt: NOW,
  });
  return id;
}

async function seedMilestone(projectId: string, createdBy: string, title: string) {
  const id = ids.ulid();
  await db.insert(milestones).values({
    id,
    projectId,
    title,
    description: '',
    dueDate: null,
    status: 'completed',
    completedAt: NOW,
    position: ids.ulid(),
    createdBy,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
  });
  return id;
}

async function seedEvent(
  projectId: string,
  createdBy: string,
  attendeeIds: string[],
  overrides: { title?: string; version?: number; startsAt?: number } = {},
) {
  const id = ids.ulid();
  const startsAt = overrides.startsAt ?? NOW + 3_600_000;
  await db.insert(calendarEvents).values({
    id,
    projectId,
    visibility: 'public',
    title: overrides.title ?? 'Planning',
    description: '',
    location: '',
    meetingUrl: null,
    startsAt,
    endsAt: startsAt + 3_600_000,
    allDay: false,
    timezone: 'UTC',
    status: 'scheduled',
    createdBy,
    version: overrides.version ?? 2,
    createdAt: NOW,
    updatedAt: NOW,
    cancelledAt: null,
    deletedAt: null,
  });
  if (attendeeIds.length > 0) {
    await db
      .insert(calendarEventAttendees)
      .values(attendeeIds.map((userId) => ({ eventId: id, userId })));
  }
  return (await db.select().from(calendarEvents).where(eq(calendarEvents.id, id)).get())!;
}

async function seedChannel(
  kind: 'project' | 'dm',
  creatorId: string,
  memberIds: string[],
  options: { projectId?: string | null; muted?: string[]; name?: string } = {},
) {
  const id = ids.ulid();
  await db.insert(channels).values({
    id,
    kind,
    projectId: options.projectId ?? null,
    name: kind === 'dm' ? null : (options.name ?? `channel-${run}-${ids.ulid()}`),
    topic: '',
    dmKey: kind === 'dm' ? `dm-${ids.ulid()}` : null,
    createdBy: creatorId,
    createdAt: NOW,
    updatedAt: NOW,
    lastMessageId: null,
    archivedAt: null,
    deletedAt: null,
  });
  const members = [...new Set([creatorId, ...memberIds])];
  await db.insert(channelMembers).values(
    members.map((userId) => ({
      channelId: id,
      userId,
      joinedAt: NOW,
      muted: options.muted?.includes(userId) ? 1 : 0,
    })),
  );
  return id;
}

async function seedMessage(
  channelId: string,
  authorId: string,
  body: string,
  mentions: { type: 'user' | 'all'; id?: string }[] = [],
) {
  const id = ids.ulid();
  await db.insert(messages).values({
    id,
    channelId,
    authorId,
    kind: 'user',
    body,
    clientMsgId: null,
    createdAt: NOW,
  });
  if (mentions.length > 0) {
    await db.insert(messageMentions).values(
      mentions.map((mention) => ({
        messageId: id,
        targetType: mention.type,
        targetId: mention.id ?? '',
      })),
    );
  }
  return id;
}

async function setPreference(
  userId: string,
  type: (typeof NOTIFICATION_TYPES)[number],
  values: { inApp?: boolean; push?: boolean; email?: boolean },
) {
  await db
    .insert(notificationPreferences)
    .values({
      userId,
      type,
      inApp: values.inApp ?? true,
      push: values.push ?? true,
      email: values.email ?? true,
    })
    .onConflictDoUpdate({
      target: [notificationPreferences.userId, notificationPreferences.type],
      set: {
        inApp: values.inApp ?? true,
        push: values.push ?? true,
        email: values.email ?? true,
      },
    });
}

async function muteProject(userId: string, projectId: string) {
  await db.insert(projectMutes).values({ userId, projectId, createdAt: NOW });
}

interface Recorder {
  notified: { userId: string; notification: NotificationDto }[];
  pushed: PushCandidate[];
  deps: Parameters<typeof processNotificationEvent>[2];
}

function recorder(): Recorder {
  const notified: Recorder['notified'] = [];
  const pushed: PushCandidate[] = [];
  return {
    notified,
    pushed,
    deps: {
      now: () => NOW,
      escalationDelayMinutes: 10,
      notify: async (userId, notification) => {
        notified.push({ userId, notification });
      },
      push: async (candidate) => {
        pushed.push(candidate);
      },
    },
  };
}

function activity(
  type: string,
  overrides: Partial<NotificationActivityEvent> = {},
): NotificationActivityEvent {
  return {
    id: ids.ulid(),
    type,
    actorId: null,
    projectId: null,
    entityType: 'unknown',
    entityId: ids.ulid(),
    audience: 'project',
    audienceUserId: null,
    payload: {},
    createdAt: NOW,
    ...overrides,
  };
}

async function processWith(
  event: NotificationActivityEvent,
): Promise<NotificationProcessResult & Recorder> {
  const recorderState = recorder();
  const result = await processNotificationEvent(bindings, event, recorderState.deps);
  return { ...result, ...recorderState };
}

async function seedReminder(userId: string): Promise<string> {
  const id = ids.ulid();
  await db.insert(reminders).values({
    id,
    userId,
    text: 'Check the deploy',
    remindAt: NOW - 60_000,
    status: 'sent',
    sourceChannelId: null,
    sourceMessageId: null,
    createdAt: NOW - 120_000,
    sentAt: NOW - 60_000,
    acknowledgedAt: null,
  });
  return id;
}

async function rowsFor(userId: string) {
  return db.select().from(notifications).where(eq(notifications.userId, userId));
}

describe('notification rule registry', () => {
  it('covers every notification type in §4', () => {
    expect(NOTIFICATION_TYPES).toHaveLength(13);
    const sourceTypes = [
      'message.mention',
      'task.commented',
      'dm.message',
      'task.assigned',
      'task.status_changed',
      'milestone.completed',
      'project.member_added',
      'event.created',
      'event.updated',
      'event.cancelled',
      'event.reminder',
      'reminder.due',
      'invite.accepted',
    ];
    for (const type of sourceTypes) {
      expect(hasNotificationRule(type), `missing rule for ${type}`).toBe(true);
    }
    expect(Object.keys(notificationRules).sort()).toEqual([...sourceTypes].sort());
  });

  it('carries the §4 default table, including critical types', () => {
    expect(defaultPrefs.mention).toEqual({ inApp: true, push: true, email: true, critical: true });
    expect(defaultPrefs['task.commented']).toEqual({
      inApp: true,
      push: false,
      email: false,
      critical: false,
    });
    expect(defaultPrefs['event.reminder'].critical).toBe(true);
    expect(defaultPrefs['reminder.due'].critical).toBe(true);
  });
});

describe('task rules', () => {
  it('assigns a task notification to the new assignee with a versioned dedupe key', async () => {
    const { actor, member, projectId } = await fixture();
    const task = await seedTask(projectId, actor.id, member.id);
    const event = activity('task.assigned', {
      actorId: actor.id,
      projectId,
      entityType: 'task',
      entityId: task.id,
      payload: { assigneeId: member.id },
    });
    const result = await processWith(event);

    const rows = await rowsFor(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'task.assigned',
      critical: false,
      projectId,
      dedupeKey: `task.assigned:${task.id}:${member.id}:${task.version}`,
      url: `/projects/${projectId}/tasks/${task.id}`,
      readAt: null,
      escalationDueAt: null,
    });
    expect(result.notified.map((item) => item.userId)).toEqual([member.id]);
    expect(result.pushed).toHaveLength(1);
  });

  it('never notifies the actor for an assignment', async () => {
    const { actor, projectId } = await fixture();
    const task = await seedTask(projectId, actor.id, actor.id);
    const result = await processWith(
      activity('task.assigned', {
        actorId: actor.id,
        projectId,
        entityType: 'task',
        entityId: task.id,
        payload: { assigneeId: actor.id },
      }),
    );
    expect(result.created).toHaveLength(0);
    expect(await rowsFor(actor.id)).toHaveLength(0);
  });

  it('drops the recipient when they lost project access before consume', async () => {
    const { actor, member, projectId } = await fixture();
    const task = await seedTask(projectId, actor.id, member.id);
    await db
      .delete(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, member.id)));

    const result = await processWith(
      activity('task.assigned', {
        actorId: actor.id,
        projectId,
        entityType: 'task',
        entityId: task.id,
        payload: { assigneeId: member.id },
      }),
    );
    expect(result.created).toHaveLength(0);
    expect(result.skipped).toBe(1);
    expect(await rowsFor(member.id)).toHaveLength(0);
  });

  it('honours in_app and push preferences', async () => {
    const { actor, member, projectId } = await fixture();
    const task = await seedTask(projectId, actor.id, member.id);
    const event = activity('task.assigned', {
      actorId: actor.id,
      projectId,
      entityType: 'task',
      entityId: task.id,
      payload: { assigneeId: member.id },
    });

    await setPreference(member.id, 'task.assigned', { push: false });
    const noPush = await processWith(event);
    expect(noPush.created).toHaveLength(1);
    expect(noPush.pushed).toHaveLength(0);

    await db.delete(notifications).where(eq(notifications.userId, member.id));
    await setPreference(member.id, 'task.assigned', { inApp: false });
    const noInApp = await processWith(event);
    expect(noInApp.created).toHaveLength(0);
    expect(await rowsFor(member.id)).toHaveLength(0);
  });

  it('notifies task author and assignee on a status change, excluding the actor', async () => {
    const { admin, actor, member, projectId } = await fixture();
    const task = await seedTask(projectId, admin.id, member.id);
    const result = await processWith(
      activity('task.status_changed', {
        actorId: actor.id,
        projectId,
        entityType: 'task',
        entityId: task.id,
        payload: { from: 'todo', to: 'in_progress' },
      }),
    );

    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.dedupeKey, `task.status_changed:${task.id}:${task.version}`));
    expect(rows.map((row) => row.userId).sort()).toEqual([admin.id, member.id].sort());
    expect(result.created).toHaveLength(2);
  });

  it('splits comment mentions from ordinary comment notifications', async () => {
    const { admin, actor, member, projectId } = await fixture();
    const task = await seedTask(projectId, admin.id, member.id);
    const commentId = await seedComment(task.id, actor.id, 'Please review this');
    const result = await processWith(
      activity('task.commented', {
        actorId: actor.id,
        projectId,
        entityType: 'comment',
        entityId: commentId,
        payload: { commentId, mentions: [member.id] },
      }),
    );

    const all = await db.select().from(notifications);
    const mention = all.find((row) => row.userId === member.id);
    const comment = all.find((row) => row.userId === admin.id);
    expect(mention).toMatchObject({
      type: 'mention',
      critical: true,
      dedupeKey: `mention:${commentId}`,
    });
    expect(mention?.escalationDueAt).toBe(NOW + ESCALATION_MS);
    expect(comment).toMatchObject({
      type: 'task.commented',
      dedupeKey: `task.commented:${commentId}`,
      critical: false,
    });
    // The mentioned user is not also sent a task.commented notification.
    expect(all.filter((row) => row.userId === member.id)).toHaveLength(1);
    expect(result.created).toHaveLength(2);
  });
});

describe('chat rules', () => {
  it('notifies direct and @all mentions, excluding the author and non-members', async () => {
    const { actor, member, outsider, projectId } = await fixture();
    const channelId = await seedChannel('project', actor.id, [member.id, outsider.id], {
      projectId,
    });
    const messageId = await seedMessage(channelId, actor.id, 'Hello team', [
      { type: 'user', id: member.id },
      { type: 'all' },
    ]);

    const result = await processWith(
      activity('message.mention', {
        actorId: actor.id,
        projectId,
        entityType: 'message',
        entityId: messageId,
        audience: 'user',
        audienceUserId: member.id,
        payload: { channelId, messageId },
      }),
    );

    const rows = await rowsFor(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'mention',
      url: `/chat/${channelId}?around=${messageId}`,
      dedupeKey: `mention:${messageId}`,
      critical: true,
    });
    expect(result.created).toHaveLength(1);
  });

  it('expands @all to every other channel member', async () => {
    const { actor, member, outsider, projectId } = await fixture();
    const channelId = await seedChannel('project', actor.id, [member.id, outsider.id], {
      projectId,
    });
    await db
      .delete(channelMembers)
      .where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, outsider.id)));
    const messageId = await seedMessage(channelId, actor.id, 'Everyone please read', [
      { type: 'all' },
    ]);

    const result = await processWith(
      activity('message.mention', {
        actorId: actor.id,
        projectId,
        entityType: 'message',
        entityId: messageId,
        payload: { channelId, messageId },
      }),
    );

    // outsider is still a channel member but lost project access -> dropped.
    expect(result.created).toHaveLength(1);
    expect(await rowsFor(member.id)).toHaveLength(1);
    expect(await rowsFor(outsider.id)).toHaveLength(0);
  });

  it('suppresses @all push in a muted channel but keeps direct-mention push', async () => {
    const { actor, member, projectId } = await fixture();
    const channelId = await seedChannel('project', actor.id, [member.id], {
      projectId,
      muted: [member.id],
    });
    const allMessage = await seedMessage(channelId, actor.id, 'Team update', [{ type: 'all' }]);
    const allResult = await processWith(
      activity('message.mention', {
        actorId: actor.id,
        projectId,
        entityType: 'message',
        entityId: allMessage,
        payload: { channelId, messageId: allMessage },
      }),
    );
    expect(allResult.created).toHaveLength(1);
    expect(allResult.pushed).toHaveLength(0);

    const directMessage = await seedMessage(channelId, actor.id, 'Just for you', [
      { type: 'user', id: member.id },
    ]);
    const directResult = await processWith(
      activity('message.mention', {
        actorId: actor.id,
        projectId,
        entityType: 'message',
        entityId: directMessage,
        payload: { channelId, messageId: directMessage },
      }),
    );
    expect(directResult.created).toHaveLength(1);
    expect(directResult.pushed).toHaveLength(1);
  });

  it('keeps notification inserts idempotent when an event is re-processed', async () => {
    const { actor, member, projectId } = await fixture();
    const channelId = await seedChannel('project', actor.id, [member.id], { projectId });
    const messageId = await seedMessage(channelId, actor.id, 'Hi', [
      { type: 'user', id: member.id },
    ]);
    const event = activity('message.mention', {
      actorId: actor.id,
      projectId,
      entityType: 'message',
      entityId: messageId,
      payload: { channelId, messageId },
    });

    const first = await processWith(event);
    const second = await processWith(event);
    expect(first.created).toHaveLength(1);
    expect(second.created).toHaveLength(0);
    expect(await rowsFor(member.id)).toHaveLength(1);
  });

  it('collapses consecutive unread DMs in one channel into one notification', async () => {
    const { actor, member } = await fixture();
    const channelId = await seedChannel('dm', actor.id, [member.id]);
    const firstMessage = await seedMessage(channelId, actor.id, 'First message');
    const secondMessage = await seedMessage(channelId, actor.id, 'Second message');

    const first = await processWith(
      activity('dm.message', {
        actorId: actor.id,
        entityType: 'message',
        entityId: firstMessage,
        audience: 'user',
        audienceUserId: member.id,
        payload: { channelId, messageId: firstMessage },
      }),
    );
    const second = await processWith(
      activity('dm.message', {
        actorId: actor.id,
        entityType: 'message',
        entityId: secondMessage,
        audience: 'user',
        audienceUserId: member.id,
        payload: { channelId, messageId: secondMessage },
      }),
    );

    const rows = await rowsFor(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.body).toBe('Second message');
    expect(rows[0]?.entityId).toBe(secondMessage);
    expect(first.created[0]?.id).toBe(second.created[0]?.id);
    expect(rows[0]?.dedupeKey).toBe(`dm:${firstMessage}`);
  });

  it('starts a new DM notification once the collapsed one is read', async () => {
    const { actor, member } = await fixture();
    const channelId = await seedChannel('dm', actor.id, [member.id]);
    const firstMessage = await seedMessage(channelId, actor.id, 'First');
    await processWith(
      activity('dm.message', {
        actorId: actor.id,
        entityType: 'message',
        entityId: firstMessage,
        audience: 'user',
        audienceUserId: member.id,
        payload: { channelId, messageId: firstMessage },
      }),
    );
    await db.update(notifications).set({ readAt: NOW }).where(eq(notifications.userId, member.id));

    const secondMessage = await seedMessage(channelId, actor.id, 'Second');
    await processWith(
      activity('dm.message', {
        actorId: actor.id,
        entityType: 'message',
        entityId: secondMessage,
        audience: 'user',
        audienceUserId: member.id,
        payload: { channelId, messageId: secondMessage },
      }),
    );

    expect(await rowsFor(member.id)).toHaveLength(2);
  });
});

describe('project and admin rules', () => {
  it('notifies every project member who did not complete the milestone', async () => {
    const { actor, member, outsider, projectId } = await fixture();
    const milestoneId = await seedMilestone(projectId, actor.id, 'Launch');
    const result = await processWith(
      activity('milestone.completed', {
        actorId: actor.id,
        projectId,
        entityType: 'milestone',
        entityId: milestoneId,
        payload: { title: 'Launch' },
      }),
    );

    const rows = await rowsFor(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'milestone.completed',
      url: `/projects/${projectId}/milestones`,
    });
    expect(await rowsFor(outsider.id)).toHaveLength(0);
    expect(await rowsFor(actor.id)).toHaveLength(0);
    expect(result.created).toHaveLength(1);
  });

  it('notifies the added project member', async () => {
    const { admin, member, projectId } = await fixture();
    const result = await processWith(
      activity('project.member_added', {
        actorId: admin.id,
        projectId,
        entityType: 'project',
        entityId: projectId,
        payload: { userId: member.id },
      }),
    );
    const rows = await rowsFor(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'project.member_added',
      url: `/projects/${projectId}`,
      dedupeKey: `project.member_added:${projectId}:${member.id}`,
    });
    expect(result.pushed).toHaveLength(1);
  });

  it('notifies the inviting admin when an invite is accepted', async () => {
    const { admin, actor } = await fixture();
    const inviteId = ids.ulid();
    await db.insert(invites).values({
      id: inviteId,
      email: `invitee-${inviteId.toLowerCase()}@example.com`,
      tokenHash: `hash-${inviteId}`,
      invitedBy: admin.id,
      createdAt: NOW,
      expiresAt: NOW + 86_400_000,
      acceptedAt: NOW,
      acceptedUserId: actor.id,
    });

    const result = await processWith(
      activity('invite.accepted', {
        actorId: actor.id,
        audience: 'admins',
        entityType: 'invite',
        entityId: inviteId,
        payload: { email: 'invitee@example.com' },
      }),
    );
    const rows = await rowsFor(admin.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'invite.accepted',
      url: '/admin/members',
      dedupeKey: `invite.accepted:${inviteId}`,
    });
    expect(result.created).toHaveLength(1);
  });
});

describe('calendar and reminder rules', () => {
  it('invites attendees except the creator', async () => {
    const { actor, member, outsider, projectId } = await fixture();
    const event = await seedEvent(projectId, actor.id, [member.id, outsider.id]);
    const result = await processWith(
      activity('event.created', {
        actorId: actor.id,
        projectId,
        entityType: 'calendar_event',
        entityId: event.id,
        payload: { title: event.title, startsAt: event.startsAt, attendeeIds: [member.id] },
      }),
    );

    const rows = await rowsFor(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'event.invited',
      url: `/calendar?event=${event.id}`,
      dedupeKey: `event.invited:${event.id}:${event.version}`,
    });
    expect(await rowsFor(outsider.id)).toHaveLength(0);
    expect(result.created).toHaveLength(1);
  });

  it('notifies attendees on update and cancellation', async () => {
    const { actor, member, projectId } = await fixture();
    const event = await seedEvent(projectId, actor.id, [member.id]);
    const updated = await processWith(
      activity('event.updated', {
        actorId: actor.id,
        projectId,
        entityType: 'calendar_event',
        entityId: event.id,
        payload: { title: event.title, startsAt: event.startsAt },
      }),
    );
    const cancelled = await processWith(
      activity('event.cancelled', {
        actorId: actor.id,
        projectId,
        entityType: 'calendar_event',
        entityId: event.id,
        payload: { title: event.title, startsAt: event.startsAt },
      }),
    );

    expect(updated.created.map((n) => n.type)).toEqual(['event.updated']);
    expect(cancelled.created.map((n) => n.type)).toEqual(['event.cancelled']);
    expect(await rowsFor(member.id)).toHaveLength(2);
  });

  it('invites only newly added attendees on an update', async () => {
    const { actor, member, outsider, projectId } = await fixture();
    await db.insert(projectMembers).values({
      projectId,
      userId: outsider.id,
      addedBy: actor.id,
      addedAt: NOW,
    });
    const event = await seedEvent(projectId, actor.id, [actor.id, member.id, outsider.id]);
    const result = await processWith(
      activity('event.updated', {
        actorId: actor.id,
        projectId,
        entityType: 'calendar_event',
        entityId: event.id,
        payload: {
          title: event.title,
          startsAt: event.startsAt,
          attendeeIds: [actor.id, member.id, outsider.id],
          addedAttendeeIds: [outsider.id],
        },
      }),
    );

    expect((await rowsFor(member.id)).map((row) => row.type)).toEqual(['event.updated']);
    expect((await rowsFor(outsider.id)).map((row) => row.type)).toEqual(['event.invited']);
    expect(await rowsFor(actor.id)).toHaveLength(0);
    expect(result.created).toHaveLength(2);
  });

  it('sets an escalation deadline for an event reminder when email is on', async () => {
    const { member, actor, projectId } = await fixture();
    const event = await seedEvent(projectId, actor.id, [member.id]);
    const result = await processWith(
      activity('event.reminder', {
        audience: 'user',
        audienceUserId: member.id,
        entityType: 'calendar_event',
        entityId: event.id,
        payload: { offsetMinutes: 10 },
      }),
    );

    const rows = await rowsFor(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'event.reminder',
      critical: true,
      title: 'Starts in 10 minutes: Planning',
      dedupeKey: `event.reminder:${event.id}:10:${event.startsAt}`,
      escalationDueAt: NOW + ESCALATION_MS,
    });
    expect(result.pushed).toHaveLength(1);
  });

  it('does not set an escalation deadline when the email preference is off', async () => {
    const { member, actor, projectId } = await fixture();
    const event = await seedEvent(projectId, actor.id, [member.id]);
    await setPreference(member.id, 'event.reminder', { email: false });
    await processWith(
      activity('event.reminder', {
        audience: 'user',
        audienceUserId: member.id,
        entityType: 'calendar_event',
        entityId: event.id,
        payload: { offsetMinutes: 5 },
      }),
    );
    const rows = await rowsFor(member.id);
    expect(rows[0]?.escalationDueAt).toBeNull();
    expect(rows[0]?.critical).toBe(true);
  });

  it('notifies the reminder owner', async () => {
    const { member } = await fixture();
    const reminderId = await seedReminder(member.id);
    const result = await processWith(
      activity('reminder.due', {
        audience: 'user',
        audienceUserId: member.id,
        entityType: 'reminder',
        entityId: reminderId,
      }),
    );
    const rows = await rowsFor(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'reminder.due',
      critical: true,
      url: '/me/reminders',
      dedupeKey: `reminder.due:${reminderId}`,
    });
    expect(result.created).toHaveLength(1);
  });
});

describe('project mute', () => {
  it('records an in-app notification but suppresses push for a muted project', async () => {
    const { actor, member, projectId } = await fixture();
    const task = await seedTask(projectId, actor.id, member.id);
    await muteProject(member.id, projectId);

    const result = await processWith(
      activity('task.assigned', {
        actorId: actor.id,
        projectId,
        entityType: 'task',
        entityId: task.id,
        payload: { assigneeId: member.id },
      }),
    );
    expect(result.created).toHaveLength(1);
    expect(result.pushed).toHaveLength(0);
    expect(await rowsFor(member.id)).toHaveLength(1);
  });

  it('lets mute-exempt mentions through even in a muted project', async () => {
    const { actor, member, projectId } = await fixture();
    const channelId = await seedChannel('project', actor.id, [member.id], { projectId });
    const messageId = await seedMessage(channelId, actor.id, 'Ping', [
      { type: 'user', id: member.id },
    ]);
    await muteProject(member.id, projectId);

    const result = await processWith(
      activity('message.mention', {
        actorId: actor.id,
        projectId,
        entityType: 'message',
        entityId: messageId,
        payload: { channelId, messageId },
      }),
    );
    expect(result.created).toHaveLength(1);
    expect(result.pushed).toHaveLength(1);
    expect((await rowsFor(member.id))[0]?.escalationDueAt).toBe(NOW + ESCALATION_MS);
  });
});

interface Scenario {
  type: NotificationType;
  event: NotificationActivityEvent;
  recipientId: string;
  actorId: string;
  projectId: string | null;
  revokeAccess: () => Promise<void>;
}

/**
 * One ready-to-consume event for every notification type, with a single
 * intended recipient. Used by the recipient-check matrix below.
 */
async function buildScenario(type: NotificationType): Promise<Scenario> {
  const base = await fixture();
  const project = base.projectId;
  const recipient = base.member.id;

  switch (type) {
    case 'mention': {
      const channelId = await seedChannel('project', base.actor.id, [recipient], {
        projectId: project,
      });
      const messageId = await seedMessage(channelId, base.actor.id, 'Mention', [
        { type: 'user', id: recipient },
      ]);
      return {
        type,
        recipientId: recipient,
        actorId: base.actor.id,
        projectId: project,
        event: activity('message.mention', {
          actorId: base.actor.id,
          projectId: project,
          entityType: 'message',
          entityId: messageId,
          payload: { channelId, messageId },
        }),
        revokeAccess: async () => {
          await db
            .delete(channelMembers)
            .where(
              and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, recipient)),
            );
        },
      };
    }
    case 'dm': {
      const channelId = await seedChannel('dm', base.actor.id, [recipient]);
      const messageId = await seedMessage(channelId, base.actor.id, 'Direct');
      return {
        type,
        recipientId: recipient,
        actorId: base.actor.id,
        projectId: null,
        event: activity('dm.message', {
          actorId: base.actor.id,
          entityType: 'message',
          entityId: messageId,
          audience: 'user',
          audienceUserId: recipient,
          payload: { channelId, messageId },
        }),
        revokeAccess: async () => {
          await db
            .delete(channelMembers)
            .where(
              and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, recipient)),
            );
        },
      };
    }
    case 'task.assigned': {
      const task = await seedTask(project, base.actor.id, recipient);
      return {
        type,
        recipientId: recipient,
        actorId: base.actor.id,
        projectId: project,
        event: activity('task.assigned', {
          actorId: base.actor.id,
          projectId: project,
          entityType: 'task',
          entityId: task.id,
          payload: { assigneeId: recipient },
        }),
        revokeAccess: async () => {
          await db
            .delete(projectMembers)
            .where(
              and(eq(projectMembers.projectId, project), eq(projectMembers.userId, recipient)),
            );
        },
      };
    }
    case 'task.commented':
    case 'task.status_changed': {
      const task = await seedTask(project, recipient, null);
      const event =
        type === 'task.commented'
          ? activity('task.commented', {
              actorId: base.actor.id,
              projectId: project,
              entityType: 'comment',
              entityId: await seedComment(task.id, base.actor.id, 'A comment'),
              payload: { commentId: ids.ulid(), mentions: [] },
            })
          : activity('task.status_changed', {
              actorId: base.actor.id,
              projectId: project,
              entityType: 'task',
              entityId: task.id,
              payload: { from: 'todo', to: 'done' },
            });
      if (type === 'task.commented') {
        const [comment] = await db
          .select()
          .from(taskComments)
          .where(eq(taskComments.taskId, task.id));
        event.entityId = comment!.id;
        event.payload = { commentId: comment!.id };
      }
      return {
        type,
        recipientId: recipient,
        actorId: base.actor.id,
        projectId: project,
        event,
        revokeAccess: async () => {
          await db
            .delete(projectMembers)
            .where(
              and(eq(projectMembers.projectId, project), eq(projectMembers.userId, recipient)),
            );
        },
      };
    }
    case 'milestone.completed': {
      const milestoneId = await seedMilestone(project, base.actor.id, 'Milestone');
      return {
        type,
        recipientId: recipient,
        actorId: base.actor.id,
        projectId: project,
        event: activity('milestone.completed', {
          actorId: base.actor.id,
          projectId: project,
          entityType: 'milestone',
          entityId: milestoneId,
        }),
        revokeAccess: async () => {
          await db
            .delete(projectMembers)
            .where(
              and(eq(projectMembers.projectId, project), eq(projectMembers.userId, recipient)),
            );
        },
      };
    }
    case 'project.member_added':
      return {
        type,
        recipientId: recipient,
        actorId: base.admin.id,
        projectId: project,
        event: activity('project.member_added', {
          actorId: base.admin.id,
          projectId: project,
          entityType: 'project',
          entityId: project,
          payload: { userId: recipient },
        }),
        revokeAccess: async () => {
          await db
            .delete(projectMembers)
            .where(
              and(eq(projectMembers.projectId, project), eq(projectMembers.userId, recipient)),
            );
        },
      };
    case 'event.invited':
    case 'event.updated':
    case 'event.cancelled': {
      const event = await seedEvent(project, base.actor.id, [recipient]);
      const sourceType =
        type === 'event.invited'
          ? 'event.created'
          : type === 'event.updated'
            ? 'event.updated'
            : 'event.cancelled';
      return {
        type,
        recipientId: recipient,
        actorId: base.actor.id,
        projectId: project,
        event: activity(sourceType, {
          actorId: base.actor.id,
          projectId: project,
          entityType: 'calendar_event',
          entityId: event.id,
          payload: { title: event.title, startsAt: event.startsAt },
        }),
        revokeAccess: async () => {
          await db
            .delete(projectMembers)
            .where(
              and(eq(projectMembers.projectId, project), eq(projectMembers.userId, recipient)),
            );
        },
      };
    }
    case 'event.reminder': {
      const event = await seedEvent(project, base.actor.id, [recipient]);
      return {
        type,
        recipientId: recipient,
        actorId: '',
        projectId: project,
        event: activity('event.reminder', {
          audience: 'user',
          audienceUserId: recipient,
          entityType: 'calendar_event',
          entityId: event.id,
          payload: { offsetMinutes: 15 },
        }),
        revokeAccess: async () => {
          await db
            .delete(projectMembers)
            .where(
              and(eq(projectMembers.projectId, project), eq(projectMembers.userId, recipient)),
            );
        },
      };
    }
    case 'reminder.due': {
      const reminderId = await seedReminder(recipient);
      return {
        type,
        recipientId: recipient,
        actorId: '',
        projectId: null,
        event: activity('reminder.due', {
          audience: 'user',
          audienceUserId: recipient,
          entityType: 'reminder',
          entityId: reminderId,
        }),
        revokeAccess: async () => {
          await db.update(users).set({ status: 'disabled' }).where(eq(users.id, recipient));
        },
      };
    }
    case 'invite.accepted': {
      const inviteId = ids.ulid();
      await db.insert(invites).values({
        id: inviteId,
        email: `invitee-${inviteId.toLowerCase()}@example.com`,
        tokenHash: `hash-${inviteId}`,
        invitedBy: base.admin.id,
        createdAt: NOW,
        expiresAt: NOW + 86_400_000,
        acceptedAt: NOW,
      });
      return {
        type,
        recipientId: base.admin.id,
        actorId: base.actor.id,
        projectId: null,
        event: activity('invite.accepted', {
          actorId: base.actor.id,
          audience: 'admins',
          entityType: 'invite',
          entityId: inviteId,
          payload: { email: 'invitee@example.com' },
        }),
        revokeAccess: async () => {
          await db.delete(invites).where(eq(invites.id, inviteId));
        },
      };
    }
  }
}

describe('recipient check matrix', () => {
  it('delivers to the resolved recipient and never to the actor', async () => {
    for (const type of NOTIFICATION_TYPES) {
      const scenario = await buildScenario(type);
      const recorderState = recorder();
      const result = await processNotificationEvent(bindings, scenario.event, recorderState.deps);

      expect(result.created.length, `${type}: expected a notification`).toBeGreaterThan(0);
      const recipientRows = await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, scenario.recipientId), eq(notifications.type, type)));
      expect(recipientRows.length, `${type}: recipient row`).toBe(1);
      if (scenario.actorId) {
        const actorRows = await db
          .select()
          .from(notifications)
          .where(and(eq(notifications.userId, scenario.actorId), eq(notifications.type, type)));
        expect(actorRows.length, `${type}: actor must not be notified`).toBe(0);
      }
    }
  });

  it('drops the notification when access was lost before consume', async () => {
    for (const type of NOTIFICATION_TYPES) {
      const scenario = await buildScenario(type);
      await scenario.revokeAccess();
      const recorderState = recorder();
      const result = await processNotificationEvent(bindings, scenario.event, recorderState.deps);

      expect(result.created, `${type}: no notification after access loss`).toHaveLength(0);
      expect(recorderState.notified, `${type}: no live frame`).toHaveLength(0);
    }
  });

  it('honours in_app = off for every type', async () => {
    for (const type of NOTIFICATION_TYPES) {
      const scenario = await buildScenario(type);
      await setPreference(scenario.recipientId, type, { inApp: false });
      const result = await processWith(scenario.event);
      expect(result.created, `${type}: in_app off`).toHaveLength(0);
      const rows = await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, scenario.recipientId), eq(notifications.type, type)));
      expect(rows, `${type}: no row when in_app is off`).toHaveLength(0);
    }
  });

  it('applies project mute to every non-exempt type and skips it for exceptions', async () => {
    for (const type of NOTIFICATION_TYPES) {
      const scenario = await buildScenario(type);
      if (!scenario.projectId) continue;
      // Force push on so the mute check is meaningful for push-default-off types.
      await setPreference(scenario.recipientId, type, { push: true });
      await muteProject(scenario.recipientId, scenario.projectId);
      const recorderState = recorder();
      const result = await processNotificationEvent(bindings, scenario.event, recorderState.deps);

      expect(result.created.length, `${type}: in-app row survives mute`).toBeGreaterThan(0);
      const pushedToRecipient = recorderState.pushed.some(
        (candidate) => candidate.userId === scenario.recipientId,
      );
      if (MUTE_EXEMPT_NOTIFICATION_TYPES.includes(type)) {
        expect(pushedToRecipient, `${type}: exceptions ignore project mute`).toBe(true);
      } else {
        expect(pushedToRecipient, `${type}: muted project suppresses push`).toBe(false);
      }
    }
  });
});

describe('delivery seam', () => {
  it('never writes or notifies for events without a rule', async () => {
    const { actor, projectId } = await fixture();
    const result = await processWith(
      activity('task.created', {
        actorId: actor.id,
        projectId,
        entityType: 'task',
        entityId: ids.ulid(),
        payload: { title: 'Nope' },
      }),
    );
    expect(result.created).toHaveLength(0);
    expect(result.notified).toHaveLength(0);
  });

  it('skips disabled recipients', async () => {
    const { actor, member, projectId } = await fixture();
    const task = await seedTask(projectId, actor.id, member.id);
    await db.update(users).set({ status: 'disabled' }).where(eq(users.id, member.id));
    const result = await processWith(
      activity('task.assigned', {
        actorId: actor.id,
        projectId,
        entityType: 'task',
        entityId: task.id,
        payload: { assigneeId: member.id },
      }),
    );
    expect(result.created).toHaveLength(0);
  });
});
