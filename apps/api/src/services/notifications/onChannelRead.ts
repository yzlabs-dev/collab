import { and, eq, inArray, isNull, lte } from 'drizzle-orm';
import { createDb } from '../../db/client';
import { messages, notifications } from '../../db/schema';
import type { Env } from '../../env';

/**
 * Marks the user's unread `mention`/`dm` notifications for messages at or
 * before the channel read pointer as read (`NOTIFICATIONS_AND_EVENTS.md` §6.2,
 * `REALTIME_CHAT.md` §5). T049 calls this after advancing
 * `channel_members.last_read_message_id`.
 *
 * Returns the notification ids that changed and emits `notification.updated`
 * to the user's live sockets.
 */
export async function onChannelRead(
  env: Env,
  userId: string,
  channelId: string,
  messageId: string,
  now = Date.now(),
): Promise<string[]> {
  const db = createDb(env.DB);
  const channelMessageIds = db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.channelId, channelId), lte(messages.id, messageId)));

  const updated = await db
    .update(notifications)
    .set({ readAt: now })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        inArray(notifications.type, ['mention', 'dm']),
        eq(notifications.entityType, 'message'),
        inArray(notifications.entityId, channelMessageIds),
      ),
    )
    .returning({ id: notifications.id });

  if (updated.length === 0) return [];
  const user = env.USER_DO.get(env.USER_DO.idFromName(userId));
  await Promise.all(
    updated.map((row) =>
      user.send({ t: 'notification.updated', notificationId: row.id, readAt: now }),
    ),
  );
  return updated.map((row) => row.id);
}
