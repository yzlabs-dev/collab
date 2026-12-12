import { AppError, ErrorCode } from '@collab/shared';
import type { ChannelMutationResult } from '../do/types';
import type { Actor } from '../policy';
import type { Env } from '../env';

/**
 * Read receipts and unread counters (`docs/REALTIME_CHAT.md` §5).
 *
 * Counts are always recomputed from D1: unread messages are non-deleted
 * messages newer than `channel_members.last_read_message_id` written by
 * someone else, and mentions are unread messages with a `message_mentions` row
 * for the user or `@all`.
 */
export interface UnreadCounts {
  unreadCount: number;
  mentionCount: number;
}

export interface ReadAdvance extends UnreadCounts {
  /** True when the stored pointer moved forward. */
  advanced: boolean;
  /** Stored pointer after the update. */
  pointer: string | null;
}

const ZERO: UnreadCounts = { unreadCount: 0, mentionCount: 0 };

/**
 * One grouped query for every channel the user belongs to (or the requested
 * subset). Channels without messages still appear with zero counts.
 */
export async function unreadCountsForUser(
  env: Env,
  userId: string,
  channelIds?: string[],
): Promise<Map<string, UnreadCounts>> {
  const counts = new Map<string, UnreadCounts>();
  const filter =
    channelIds && channelIds.length > 0
      ? `and cm.channel_id in (${channelIds.map(() => '?').join(', ')})`
      : '';
  const { results } = await env.DB.prepare(
    `select
       cm.channel_id as channelId,
       count(distinct m.id) as unreadCount,
       count(distinct case when mm.message_id is not null then m.id end) as mentionCount
     from channel_members cm
     join channels c on c.id = cm.channel_id and c.deleted_at is null
     left join messages m
       on m.channel_id = cm.channel_id
      and m.deleted_at is null
      and m.author_id is not cm.user_id
      and (cm.last_read_message_id is null or m.id > cm.last_read_message_id)
     left join message_mentions mm
       on mm.message_id = m.id
      and (
        (mm.target_type = 'user' and mm.target_id = cm.user_id)
        or mm.target_type = 'all'
      )
     where cm.user_id = ?
     ${filter}
     group by cm.channel_id`,
  )
    .bind(userId, ...(channelIds && channelIds.length > 0 ? channelIds : []))
    .all<{ channelId: string; unreadCount: number; mentionCount: number }>();

  for (const row of results) {
    counts.set(row.channelId, {
      unreadCount: Number(row.unreadCount),
      mentionCount: Number(row.mentionCount),
    });
  }
  return counts;
}

/** Counts for one channel; zero when the user is not a member. */
export async function unreadCountsForChannel(
  env: Env,
  userId: string,
  channelId: string,
): Promise<UnreadCounts> {
  const counts = await unreadCountsForUser(env, userId, [channelId]);
  return counts.get(channelId) ?? { ...ZERO };
}

/**
 * Advances `channel_members.last_read_message_id` monotoniclly after checking
 * the member and that the message belongs to the channel. Concurrent devices
 * are safe because the guarded update never matches a newer pointer.
 */
export async function advanceReadPointer(
  env: Env,
  userId: string,
  channelId: string,
  messageId: string,
): Promise<ReadAdvance> {
  const membership = await env.DB.prepare(
    `select cm.last_read_message_id as lastReadMessageId
       from channel_members cm
       join channels c on c.id = cm.channel_id and c.deleted_at is null
      where cm.channel_id = ? and cm.user_id = ?`,
  )
    .bind(channelId, userId)
    .first<{ lastReadMessageId: string | null }>();
  if (!membership) throw new AppError('not_found');

  const message = await env.DB.prepare('select id from messages where id = ? and channel_id = ?')
    .bind(messageId, channelId)
    .first<{ id: string }>();
  if (!message) throw new AppError('not_found');

  const previous = membership.lastReadMessageId;
  let advanced = false;
  if (previous === null || previous < messageId) {
    const result = await env.DB.prepare(
      `update channel_members
          set last_read_message_id = ?
        where channel_id = ? and user_id = ?
          and (last_read_message_id is null or last_read_message_id < ?)`,
    )
      .bind(messageId, channelId, userId, messageId)
      .run();
    advanced = (result.meta.changes ?? 0) > 0;
  }

  const pointer = advanced ? messageId : previous;
  const unread = await unreadCountsForChannel(env, userId, channelId);
  return { ...unread, advanced, pointer };
}

/**
 * REST entry point for `POST /channels/:id/read`. It runs through `ChannelDO`
 * so live delivery, notification read-state and the D1 update share the WS
 * path.
 */
export async function markChannelRead(
  env: Env,
  actor: Actor,
  channelId: string,
  messageId: string,
): Promise<UnreadCounts> {
  const result = unwrap(
    await env.CHANNEL_DO.get(env.CHANNEL_DO.idFromName(channelId)).markRead(actor.id, {
      channelId,
      messageId,
    }),
  );
  return result ?? { ...ZERO };
}

function unwrap<T>(result: ChannelMutationResult<T>): T {
  if (result.ok) return result.data as T;
  const code = ErrorCode.safeParse(result.error.code);
  const details =
    result.error.details !== undefined
      ? result.error.details
      : result.error.retryAfter === undefined
        ? undefined
        : { retryAfter: result.error.retryAfter };
  throw new AppError(code.success ? code.data : 'internal', result.error.message, details);
}
