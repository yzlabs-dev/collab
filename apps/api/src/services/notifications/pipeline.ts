import {
  createIdGenerator,
  defaultPrefs,
  isMutedProjectExempt,
  type NotificationDto,
} from '@collab/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { createDb, type Database } from '../../db/client';
import {
  calendarEvents,
  channelMembers,
  channels,
  invites,
  messages,
  milestones,
  notifications,
  notificationPreferences,
  projectMembers,
  projects,
  projectMutes,
  tasks,
  users,
  type NotificationRow,
} from '../../db/schema';
import { getConfig, type Env } from '../../env';
import { canAccessProject, canRead, canReadChannel, type Actor } from '../../policy';
import { toNotificationDto } from './dto';
import { resolveNotificationDrafts, type NotificationDraft } from './rules';
import type { NotificationActivityEvent } from './rules';
import type { PushCandidate } from './push';
import { schedulePush } from './push';

const ids = createIdGenerator();

/** Delivery seams; production uses `UserDO.notify` and the push hook. */
export interface NotificationPipelineDeps {
  notify?: (userId: string, notification: NotificationDto) => Promise<void>;
  push?: (candidate: PushCandidate) => Promise<void>;
  now?: () => number;
  escalationDelayMinutes?: number;
}

export interface NotificationProcessResult {
  created: NotificationDto[];
  skipped: number;
}

type RecipientRow = { id: string; role: 'admin' | 'member'; status: 'active' | 'disabled' };
type PreferenceRow = { inApp: boolean; push: boolean; email: boolean };

function identifierKey(userId: string, type: string): string {
  return `${userId}\u0000${type}`;
}

async function hasProjectAccess(db: Database, actor: Actor, projectId: string): Promise<boolean> {
  if (canAccessProject(actor, false)) return true;
  const row = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, actor.id)))
    .get();
  return Boolean(row);
}

/**
 * Re-runs the read policy for one recipient at consume time. A recipient who
 * lost access between emit and consume gets no notification and no error.
 */
async function recipientCanRead(
  db: Database,
  draft: NotificationDraft,
  recipient: Actor,
): Promise<boolean> {
  switch (draft.entityType) {
    case 'message': {
      const message = await db
        .select({ id: messages.id, channelId: messages.channelId })
        .from(messages)
        .where(and(eq(messages.id, draft.entityId), isNull(messages.deletedAt)))
        .get();
      if (!message) return false;
      const channel = await db
        .select({ id: channels.id, deletedAt: channels.deletedAt })
        .from(channels)
        .where(eq(channels.id, message.channelId))
        .get();
      if (!channel || channel.deletedAt !== null) return false;
      if (!canReadChannel(recipient, true)) return false;
      const member = await db
        .select({ userId: channelMembers.userId })
        .from(channelMembers)
        .where(
          and(eq(channelMembers.channelId, channel.id), eq(channelMembers.userId, recipient.id)),
        )
        .get();
      return Boolean(member);
    }
    case 'task': {
      const task = await db.select().from(tasks).where(eq(tasks.id, draft.entityId)).get();
      if (!task) return false;
      const access = task.projectId ? await hasProjectAccess(db, recipient, task.projectId) : false;
      return canRead(
        recipient,
        {
          kind: 'task',
          projectId: task.projectId,
          visibility: task.visibility,
          createdBy: task.createdBy,
          deletedAt: task.deletedAt,
        },
        access,
      );
    }
    case 'milestone': {
      const milestone = await db
        .select()
        .from(milestones)
        .where(eq(milestones.id, draft.entityId))
        .get();
      if (!milestone) return false;
      return canRead(
        recipient,
        {
          kind: 'milestone',
          projectId: milestone.projectId,
          visibility: 'public',
          createdBy: milestone.createdBy,
          deletedAt: milestone.deletedAt,
        },
        await hasProjectAccess(db, recipient, milestone.projectId),
      );
    }
    case 'calendar_event': {
      const event = await db
        .select()
        .from(calendarEvents)
        .where(eq(calendarEvents.id, draft.entityId))
        .get();
      if (!event) return false;
      const access = event.projectId
        ? await hasProjectAccess(db, recipient, event.projectId)
        : false;
      return canRead(
        recipient,
        {
          kind: 'calendar_event',
          projectId: event.projectId,
          visibility: event.visibility,
          createdBy: event.createdBy,
          deletedAt: event.deletedAt,
        },
        access,
      );
    }
    case 'project': {
      const project = await db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, draft.entityId))
        .get();
      if (!project) return false;
      return hasProjectAccess(db, recipient, project.id);
    }
    case 'invite': {
      const invite = await db
        .select({ id: invites.id })
        .from(invites)
        .where(eq(invites.id, draft.entityId))
        .get();
      return Boolean(invite) && recipient.role === 'admin';
    }
    case 'reminder':
      return draft.userId === recipient.id;
    default:
      return true;
  }
}

async function findUnreadDm(
  db: Database,
  userId: string,
  channelId: string,
): Promise<NotificationRow | undefined> {
  const rows = await db
    .select({ notification: notifications })
    .from(notifications)
    .innerJoin(messages, eq(messages.id, notifications.entityId))
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.type, 'dm'),
        isNull(notifications.readAt),
        eq(messages.channelId, channelId),
      ),
    )
    .limit(1);
  return rows[0]?.notification;
}

/**
 * Turns one activity event into notifications (`NOTIFICATIONS_AND_EVENTS.md`
 * §2, §4). Applies recipient checks in order: active user, not the actor,
 * entity still readable, effective preferences, project mute and channel mute.
 * Inserts are idempotent on `(user_id, dedupe_key)`.
 */
export async function processNotificationEvent(
  env: Env,
  event: NotificationActivityEvent,
  deps: NotificationPipelineDeps = {},
): Promise<NotificationProcessResult> {
  const db = createDb(env.DB);
  const now = deps.now?.() ?? Date.now();
  const drafts = await resolveNotificationDrafts({ db, event });
  if (drafts.length === 0) return { created: [], skipped: 0 };

  const userIds = [...new Set(drafts.map((draft) => draft.userId))];
  const recipients = await db
    .select({ id: users.id, role: users.role, status: users.status })
    .from(users)
    .where(inArray(users.id, userIds));
  const recipientById = new Map<string, RecipientRow>(recipients.map((row) => [row.id, row]));

  const preferenceRows = await db
    .select()
    .from(notificationPreferences)
    .where(inArray(notificationPreferences.userId, userIds));
  const preferenceByKey = new Map<string, PreferenceRow>(
    preferenceRows.map((row) => [identifierKey(row.userId, row.type), row]),
  );

  const muteRows = await db
    .select({ userId: projectMutes.userId, projectId: projectMutes.projectId })
    .from(projectMutes)
    .where(inArray(projectMutes.userId, userIds));
  const mutedProjects = new Set(muteRows.map((row) => `${row.userId}\u0000${row.projectId}`));

  const notify =
    deps.notify ??
    ((userId: string, notification: NotificationDto) =>
      env.USER_DO.get(env.USER_DO.idFromName(userId)).notify(notification));
  const push = deps.push ?? ((candidate: PushCandidate) => schedulePush(env, candidate));
  const escalationDelayMinutes =
    deps.escalationDelayMinutes ?? getConfig(env).ESCALATION_DELAY_MINUTES;
  const escalationDelayMs = escalationDelayMinutes * 60 * 1000;

  const created: NotificationDto[] = [];
  let skipped = 0;

  for (const draft of drafts) {
    // 1. Active user.
    const recipientRow = recipientById.get(draft.userId);
    if (!recipientRow || recipientRow.status !== 'active') {
      skipped += 1;
      continue;
    }
    // 2. Never notify the actor.
    if (event.actorId && draft.userId === event.actorId) {
      skipped += 1;
      continue;
    }
    const recipient: Actor = { id: recipientRow.id, role: recipientRow.role };

    // 3. The recipient can still read the entity.
    if (!(await recipientCanRead(db, draft, recipient))) {
      skipped += 1;
      continue;
    }

    // 4. Effective preferences; in_app off means the type is not recorded.
    const preferenceRow = preferenceByKey.get(identifierKey(draft.userId, draft.type));
    const defaults = defaultPrefs[draft.type];
    const inApp = preferenceRow ? Boolean(preferenceRow.inApp) : defaults.inApp;
    const pushEnabled = preferenceRow ? Boolean(preferenceRow.push) : defaults.push;
    const emailEnabled = preferenceRow ? Boolean(preferenceRow.email) : defaults.email;
    if (!inApp) {
      skipped += 1;
      continue;
    }

    // 5. Project mute suppresses push/email and badge counts; exceptions pass.
    const projectMuted = Boolean(
      draft.projectId &&
      mutedProjects.has(`${draft.userId}\u0000${draft.projectId}`) &&
      !isMutedProjectExempt(draft.type),
    );

    const critical = draft.critical;
    const escalationDueAt =
      critical && emailEnabled && !projectMuted ? now + escalationDelayMs : null;
    const pushAllowed = pushEnabled && !projectMuted && !draft.pushSuppressed;
    const values = {
      userId: draft.userId,
      type: draft.type,
      critical,
      projectId: draft.projectId,
      entityType: draft.entityType,
      entityId: draft.entityId,
      actorId: draft.actorId,
      title: draft.title,
      body: draft.body,
      url: draft.url,
      dedupeKey: draft.dedupeKey,
      createdAt: now,
      readAt: null,
      acknowledgedAt: null,
      escalationDueAt,
    };

    let saved: NotificationRow | undefined;
    if (draft.type === 'dm' && draft.channelId) {
      // Collapse consecutive unread DMs in one channel (§4).
      const unread = await findUnreadDm(db, draft.userId, draft.channelId);
      if (unread) {
        [saved] = await db
          .update(notifications)
          .set({
            title: draft.title,
            body: draft.body,
            entityId: draft.entityId,
            url: draft.url,
            createdAt: now,
          })
          .where(eq(notifications.id, unread.id))
          .returning();
      }
    }

    if (!saved) {
      [saved] = await db
        .insert(notifications)
        .values({ id: ids.ulid(), ...values })
        .onConflictDoNothing()
        .returning();
    }
    if (!saved) {
      skipped += 1;
      continue;
    }

    const notification = toNotificationDto(saved);
    created.push(notification);
    try {
      await notify(draft.userId, notification);
      if (pushAllowed) {
        await push({ userId: draft.userId, notification });
      }
    } catch (error) {
      // Live delivery is best-effort; the row is durable and reloads on open.
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'notification_delivery_failed',
          notificationId: notification.id,
          message: error instanceof Error ? error.message : 'unknown',
        }),
      );
    }
  }

  return { created, skipped };
}

/** Events-queue handler registered in `queues/events.ts`. */
export async function notificationEventHandler(
  event: NotificationActivityEvent,
  env: Env,
): Promise<void> {
  await processNotificationEvent(env, event);
}
