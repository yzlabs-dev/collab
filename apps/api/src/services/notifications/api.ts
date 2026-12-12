import {
  AppError,
  MUTE_EXEMPT_NOTIFICATION_TYPES,
  NOTIFICATION_TYPES,
  defaultPrefs,
  type NotificationDto,
  type NotificationListQuery,
  type NotificationPreferencesDto,
  type NotificationType,
  type Page,
  type UpdateNotificationPreferencesInput,
} from '@collab/shared';
import { and, desc, eq, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../../db/client';
import {
  notificationPreferences,
  notifications,
  projectMutes,
  reminders,
  type NotificationRow,
} from '../../db/schema';
import type { Env } from '../../env';
import type { Actor } from '../../policy';
import { getAccessibleProject } from '../projects';
import { toNotificationDto as toDto } from './dto';

async function sendUpdated(
  env: Env,
  userId: string,
  notificationId: string,
  update: { readAt?: number | null; acknowledgedAt?: number | null },
): Promise<void> {
  try {
    await env.USER_DO.get(env.USER_DO.idFromName(userId)).send({
      t: 'notification.updated',
      notificationId,
      ...update,
    });
  } catch {
    // The socket layer is best-effort; REST state is already durable.
  }
}

/** `GET /notifications`: newest first, optional unread filter. */
export async function listNotifications(
  env: Env,
  userId: string,
  query: NotificationListQuery,
): Promise<Page<NotificationDto>> {
  const db = createDb(env.DB);
  const conditions = [eq(notifications.userId, userId)];
  if (query.unread) conditions.push(isNull(notifications.readAt));
  if (query.cursor) conditions.push(lt(notifications.id, query.cursor));

  const rows = await db
    .select()
    .from(notifications)
    .where(and(...conditions))
    .orderBy(desc(notifications.id))
    .limit(query.limit + 1);

  const page = rows.slice(0, query.limit);
  return {
    items: page.map(toDto),
    nextCursor: rows.length > query.limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}

/**
 * Badge count. Muted projects still record in-app notifications but do not
 * count toward the badge; mute-exempt types still count (§4).
 */
export async function unreadNotificationCount(env: Env, userId: string): Promise<number> {
  const db = createDb(env.DB);
  const row = await db.get<{ count: number | string }>(
    sql`select count(*) as count
        from ${notifications}
        where ${notifications.userId} = ${userId}
          and ${notifications.readAt} is null
          and (
            ${inArray(notifications.type, [...MUTE_EXEMPT_NOTIFICATION_TYPES])}
            or ${notifications.projectId} is null
            or not exists (
              select 1 from project_mutes pm
              where pm.user_id = ${notifications.userId}
                and pm.project_id = ${notifications.projectId}
            )
          )`,
  );
  return Number(row?.count ?? 0);
}

async function ownedNotification(
  db: Database,
  userId: string,
  id: string,
): Promise<NotificationRow> {
  const row = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
    .get();
  if (!row) throw new AppError('not_found');
  return row;
}

/** `POST /notifications/:id/read`; returns false when it was already read. */
export async function markNotificationRead(
  env: Env,
  userId: string,
  id: string,
  now = Date.now(),
): Promise<NotificationDto> {
  const db = createDb(env.DB);
  const existing = await ownedNotification(db, userId, id);
  if (existing.readAt !== null) return toDto(existing);

  const [updated] = await db
    .update(notifications)
    .set({ readAt: now })
    .where(eq(notifications.id, existing.id))
    .returning();
  const dto = toDto(updated ?? existing);
  await sendUpdated(env, userId, dto.id, { readAt: dto.readAt });
  return dto;
}

/** `POST /notifications/read-all`. */
export async function markAllNotificationsRead(
  env: Env,
  userId: string,
  now = Date.now(),
): Promise<number> {
  const db = createDb(env.DB);
  const updated = await db
    .update(notifications)
    .set({ readAt: now })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
    .returning({ id: notifications.id });

  await Promise.all(updated.map((row) => sendUpdated(env, userId, row.id, { readAt: now })));
  return updated.length;
}

/** `POST /notifications/:id/ack`: sets both `acknowledged_at` and `read_at`. */
export async function acknowledgeNotification(
  env: Env,
  userId: string,
  id: string,
  now = Date.now(),
): Promise<NotificationDto> {
  const db = createDb(env.DB);
  const existing = await ownedNotification(db, userId, id);
  if (existing.acknowledgedAt !== null && existing.readAt !== null) {
    return toDto(existing);
  }

  const [updated] = await db
    .update(notifications)
    .set({
      acknowledgedAt: existing.acknowledgedAt ?? now,
      readAt: existing.readAt ?? now,
    })
    .where(eq(notifications.id, existing.id))
    .returning();
  const dto = toDto(updated ?? existing);
  // "Done" on a reminder notification also acknowledges the reminder itself
  // (`NOTIFICATIONS_AND_EVENTS.md` §7.1); a cancelled reminder stays cancelled.
  if (existing.type === 'reminder.due' && existing.entityType === 'reminder') {
    await db
      .update(reminders)
      .set({ status: 'acknowledged', acknowledgedAt: dto.acknowledgedAt ?? now })
      .where(
        and(
          eq(reminders.id, existing.entityId),
          eq(reminders.userId, userId),
          ne(reminders.status, 'cancelled'),
        ),
      );
  }
  await sendUpdated(env, userId, dto.id, {
    readAt: dto.readAt,
    acknowledgedAt: dto.acknowledgedAt,
  });
  return dto;
}

/** Full effective preference list with defaults filled in. */
export async function notificationPreferencesFor(
  env: Env,
  userId: string,
): Promise<NotificationPreferencesDto> {
  const db = createDb(env.DB);
  const [rows, mutes] = await Promise.all([
    db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId)),
    db
      .select({ projectId: projectMutes.projectId })
      .from(projectMutes)
      .where(eq(projectMutes.userId, userId)),
  ]);
  const byType = new Map(rows.map((row) => [row.type, row]));

  return {
    items: NOTIFICATION_TYPES.map((type) => {
      const defaults = defaultPrefs[type];
      const row = byType.get(type);
      return {
        type,
        inApp: row ? Boolean(row.inApp) : defaults.inApp,
        push: row ? Boolean(row.push) : defaults.push,
        email: row ? Boolean(row.email) : defaults.email,
        critical: defaults.critical,
      };
    }),
    mutedProjectIds: mutes.map((row) => row.projectId),
  };
}

/** Lazy upsert of the supplied preferences; omitted types keep their defaults. */
export async function updateNotificationPreferences(
  env: Env,
  userId: string,
  input: UpdateNotificationPreferencesInput,
): Promise<NotificationPreferencesDto> {
  const db = createDb(env.DB);
  const latest = new Map<
    NotificationType,
    { type: NotificationType; inApp: boolean; push: boolean; email: boolean }
  >();
  for (const item of input.items) {
    latest.set(item.type, item);
  }

  const statements: BatchItem<'sqlite'>[] = [...latest.values()].map((item) =>
    db
      .insert(notificationPreferences)
      .values({
        userId,
        type: item.type,
        inApp: item.inApp,
        push: item.push,
        email: item.email,
      })
      .onConflictDoUpdate({
        target: [notificationPreferences.userId, notificationPreferences.type],
        set: { inApp: item.inApp, push: item.push, email: item.email },
      }),
  );
  if (statements.length > 0) {
    await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  }
  return notificationPreferencesFor(env, userId);
}

/** `PUT`/`DELETE /projects/:id/mute`; inaccessible projects are 404. */
export async function setProjectMute(
  env: Env,
  actor: Actor,
  projectId: string,
  muted: boolean,
  now = Date.now(),
): Promise<void> {
  const db = createDb(env.DB);
  await getAccessibleProject(db, actor, projectId);
  if (muted) {
    await db
      .insert(projectMutes)
      .values({ userId: actor.id, projectId, createdAt: now })
      .onConflictDoNothing();
  } else {
    await db
      .delete(projectMutes)
      .where(and(eq(projectMutes.userId, actor.id), eq(projectMutes.projectId, projectId)));
  }
}
