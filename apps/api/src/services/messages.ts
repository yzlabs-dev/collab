import {
  AppError,
  ErrorCode,
  MESSAGE_MAX_CHARS,
  type EditMessageInput,
  type MessageAttachmentDto,
  type MessageDto,
  type MessageHistoryQuery,
  type MessagePage,
  type MessageReactionState,
  type MessageReactionSummary,
  type SendMessageInput,
} from '@collab/shared';
import { and, asc, desc, eq, gt, inArray, isNull, lt } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import {
  channelMembers,
  channels,
  messages,
  messageReactions,
  type ChannelRow,
  type MessageRow,
} from '../db/schema';
import type { Env } from '../env';
import type { ChannelMutationResult } from '../do/types';
import { canReadChannel, type Actor } from '../policy';
import { attachmentsByMessage } from './attachments';

/**
 * Chat message service. Persistence and fan-out happen inside `ChannelDO`;
 * this module owns REST-facing reads, message DTO hydration and the shared
 * validation used by both the DO and the routes.
 */

/** One full-text hit; T034's global search maps this into its grouped result. */
export interface MessageSearchHit {
  id: string;
  channelId: string;
  authorId: string | null;
  createdAt: number;
  snippet: string;
}

type ReactionMap = Map<string, MessageReactionSummary[]>;

/** Trims and validates a send/edit body (`docs/REALTIME_CHAT.md` §3). */
export function normalizeMessageBody(body: string, hasAttachments: boolean): string {
  const trimmed = body.trim();
  if (trimmed.length > MESSAGE_MAX_CHARS) {
    throw new AppError(
      'validation_failed',
      `Message body cannot exceed ${MESSAGE_MAX_CHARS} characters`,
      { field: 'body' },
    );
  }
  if (trimmed.length === 0 && !hasAttachments) {
    throw new AppError('validation_failed', 'Message body cannot be empty', { field: 'body' });
  }
  return trimmed;
}

/** Converts a row plus its reactions and attachments into the wire DTO. */
export function toMessageDto(
  row: MessageRow,
  reactions: MessageReactionSummary[] = [],
  attachments: MessageAttachmentDto[] = [],
): MessageDto {
  const deleted = row.deletedAt !== null;
  return {
    id: row.id,
    channelId: row.channelId,
    authorId: row.authorId,
    kind: row.kind,
    body: deleted ? '' : row.body,
    clientMsgId: row.clientMsgId,
    createdAt: row.createdAt,
    editedAt: row.editedAt,
    deleted,
    reactions: deleted ? [] : reactions,
    attachments: deleted ? [] : attachments,
  };
}

/** Reaction sets for a batch of message ids, ordered by first use. */
export async function reactionsByMessage(db: Database, messageIds: string[]): Promise<ReactionMap> {
  const map: ReactionMap = new Map();
  if (messageIds.length === 0) return map;
  const rows = await db
    .select({
      messageId: messageReactions.messageId,
      emoji: messageReactions.emoji,
      userId: messageReactions.userId,
    })
    .from(messageReactions)
    .where(inArray(messageReactions.messageId, messageIds))
    .orderBy(messageReactions.createdAt, messageReactions.emoji, messageReactions.userId);

  const byMessage = new Map<string, Map<string, string[]>>();
  for (const row of rows) {
    let emojis = byMessage.get(row.messageId);
    if (!emojis) {
      emojis = new Map();
      byMessage.set(row.messageId, emojis);
    }
    const users = emojis.get(row.emoji) ?? [];
    users.push(row.userId);
    emojis.set(row.emoji, users);
  }
  for (const [messageId, emojis] of byMessage) {
    map.set(
      messageId,
      [...emojis].map(([emoji, userIds]) => ({ emoji, userIds })),
    );
  }
  return map;
}

/** Reactions for one message, ready for `message.updated`/`reaction.updated`. */
export async function reactionsForMessage(
  db: Database,
  messageId: string,
): Promise<MessageReactionSummary[]> {
  const map = await reactionsByMessage(db, [messageId]);
  return map.get(messageId) ?? [];
}

/** Loads a live channel the actor belongs to; everything else is a 404. */
export async function loadReadableChannel(
  db: Database,
  actor: Actor,
  channelId: string,
): Promise<ChannelRow> {
  const channel = await db
    .select()
    .from(channels)
    .where(and(eq(channels.id, channelId), isNull(channels.deletedAt)))
    .get();
  if (!channel) throw new AppError('not_found');
  const member = await db
    .select({ userId: channelMembers.userId })
    .from(channelMembers)
    .where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, actor.id)))
    .get();
  if (!member || !canReadChannel(actor, true)) throw new AppError('not_found');
  return channel;
}

/** Channel id for a message id, including soft-deleted messages, or null. */
export async function findMessageChannelId(env: Env, messageId: string): Promise<string | null> {
  const row = await createDb(env.DB)
    .select({ channelId: messages.channelId })
    .from(messages)
    .where(eq(messages.id, messageId))
    .get();
  return row?.channelId ?? null;
}

async function requireMessageChannelId(env: Env, messageId: string): Promise<string> {
  const channelId = await findMessageChannelId(env, messageId);
  if (!channelId) throw new AppError('not_found');
  return channelId;
}

function channelStub(env: Env, channelId: string) {
  return env.CHANNEL_DO.get(env.CHANNEL_DO.idFromName(channelId));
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

/** REST fallback for `message.send`; the DO enforces rules and fan-out. */
export async function sendMessage(
  env: Env,
  actor: Actor,
  channelId: string,
  input: SendMessageInput,
): Promise<{ message: MessageDto; created: boolean }> {
  const existing = await createDb(env.DB)
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.channelId, channelId),
        eq(messages.authorId, actor.id),
        eq(messages.clientMsgId, input.clientMsgId),
      ),
    )
    .get();
  const message = unwrap(
    await channelStub(env, channelId).postMessage(actor.id, input, { skipRateLimit: true }),
  );
  return { message, created: !existing };
}

/**
 * Posts a server-authored `system` message (slash command results). The
 * caller has already applied its own rate limit, so the `ChannelDO` skips its
 * message bucket to avoid counting one action twice.
 */
export async function postSystemMessage(
  env: Env,
  actorId: string,
  channelId: string,
  input: { body: string; clientMsgId: string },
): Promise<MessageDto> {
  return unwrap(
    await channelStub(env, channelId).postMessage(actorId, input, {
      skipRateLimit: true,
      kind: 'system',
    }),
  );
}

/** Edits a message; only its author may call this. */
export async function editMessage(
  env: Env,
  actor: Actor,
  messageId: string,
  input: EditMessageInput,
): Promise<MessageDto> {
  const channelId = await requireMessageChannelId(env, messageId);
  return unwrap(
    await channelStub(env, channelId).editMessage(actor.id, {
      messageId,
      body: input.body,
    }),
  );
}

/** Soft deletes a message; the author or a non-DM admin may call this. */
export async function deleteMessage(
  env: Env,
  actor: Actor,
  messageId: string,
): Promise<MessageDto> {
  const channelId = await requireMessageChannelId(env, messageId);
  return unwrap(await channelStub(env, channelId).deleteMessage(actor.id, messageId));
}

/** Adds or removes one emoji reaction. Both directions are idempotent. */
export async function setReaction(
  env: Env,
  actor: Actor,
  messageId: string,
  emoji: string,
  on: boolean,
): Promise<MessageReactionState> {
  const channelId = await requireMessageChannelId(env, messageId);
  return unwrap(await channelStub(env, channelId).setReaction(actor.id, { messageId, emoji, on }));
}

async function existsBeyond(
  db: Database,
  channelId: string,
  messageId: string,
  direction: 'before' | 'after',
): Promise<boolean> {
  const row = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.channelId, channelId),
        direction === 'after' ? gt(messages.id, messageId) : lt(messages.id, messageId),
      ),
    )
    .limit(1)
    .get();
  return Boolean(row);
}

/** Ordered history for one channel, with `before`/`after`/`around` windows. */
export async function listMessages(
  env: Env,
  actor: Actor,
  channelId: string,
  query: MessageHistoryQuery,
): Promise<MessagePage> {
  const db = createDb(env.DB);
  await loadReadableChannel(db, actor, channelId);
  const limit = query.limit;

  let rows: MessageRow[];
  let hasMoreBefore: boolean;
  let hasMoreAfter = false;

  if (query.around) {
    const target = await db
      .select()
      .from(messages)
      .where(and(eq(messages.id, query.around), eq(messages.channelId, channelId)))
      .get();
    if (!target) throw new AppError('not_found');

    const beforeRows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.channelId, channelId), lt(messages.id, query.around)))
      .orderBy(desc(messages.id))
      .limit(limit + 1);
    const afterRows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.channelId, channelId), gt(messages.id, query.around)))
      .orderBy(asc(messages.id))
      .limit(limit + 1);

    const wantedBefore = Math.floor((limit - 1) / 2);
    let takeBefore = Math.min(wantedBefore, beforeRows.length);
    let takeAfter = Math.min(limit - 1 - takeBefore, afterRows.length);
    let remaining = limit - 1 - takeBefore - takeAfter;
    if (remaining > 0) {
      const extraBefore = Math.min(remaining, beforeRows.length - takeBefore);
      takeBefore += extraBefore;
      remaining -= extraBefore;
    }
    if (remaining > 0) {
      takeAfter += Math.min(remaining, afterRows.length - takeAfter);
    }

    rows = [...beforeRows.slice(0, takeBefore).reverse(), target, ...afterRows.slice(0, takeAfter)];
    hasMoreBefore = beforeRows.length > takeBefore;
    hasMoreAfter = afterRows.length > takeAfter;
  } else if (query.before) {
    const fetched = await db
      .select()
      .from(messages)
      .where(and(eq(messages.channelId, channelId), lt(messages.id, query.before)))
      .orderBy(desc(messages.id))
      .limit(limit + 1);
    hasMoreBefore = fetched.length > limit;
    rows = fetched.slice(0, limit).reverse();
    hasMoreAfter = await existsBeyond(db, channelId, rows.at(-1)?.id ?? query.before, 'after');
  } else if (query.after) {
    const fetched = await db
      .select()
      .from(messages)
      .where(and(eq(messages.channelId, channelId), gt(messages.id, query.after)))
      .orderBy(asc(messages.id))
      .limit(limit + 1);
    hasMoreAfter = fetched.length > limit;
    rows = fetched.slice(0, limit);
    hasMoreBefore = await existsBeyond(db, channelId, rows[0]?.id ?? query.after, 'before');
  } else {
    const fetched = await db
      .select()
      .from(messages)
      .where(eq(messages.channelId, channelId))
      .orderBy(desc(messages.id))
      .limit(limit + 1);
    hasMoreBefore = fetched.length > limit;
    rows = fetched.slice(0, limit).reverse();
  }

  const liveIds = rows.filter((row) => row.deletedAt === null).map((row) => row.id);
  const [reactions, attachments] = await Promise.all([
    reactionsByMessage(db, liveIds),
    attachmentsByMessage(db, liveIds),
  ]);
  return {
    items: rows.map((row) =>
      toMessageDto(row, reactions.get(row.id) ?? [], attachments.get(row.id) ?? []),
    ),
    hasMoreBefore,
    hasMoreAfter,
  };
}

/**
 * Escapes user input for an FTS5 `MATCH` expression: only letters, digits and
 * underscores become terms (so operators never leak through), every term is
 * quoted, and the last term is a prefix so search works as the user types.
 */
function ftsMatch(query: string): string {
  const terms = query.normalize('NFKC').match(/[\p{L}\p{N}_]+/gu) ?? [];
  if (terms.length === 0) return '""';
  return terms
    .map((term, index) => {
      const quoted = `"${term.replaceAll('"', '""')}"`;
      return index === terms.length - 1 ? `${quoted}*` : quoted;
    })
    .join(' ');
}

/**
 * Message search for the T034 global search service. Membership is the only
 * grant, so admins see no DM or channel they have not joined. Deleted messages
 * never appear because the trigger removes them from `messages_fts`.
 *
 * T034 calls this from the grouped search and maps `MessageSearchHit` into its
 * result shape. `projectId` restricts to that project's channels before the
 * limit is applied.
 */
export async function searchMessages(
  env: Env,
  actor: Actor,
  query: string,
  limit = 10,
  projectId?: string,
): Promise<MessageSearchHit[]> {
  if (query.trim().length < 2) return [];
  const { results } = await env.DB.prepare(
    `select m.id as id, m.channel_id as channelId, m.author_id as authorId,
            m.created_at as createdAt,
            snippet(messages_fts, 1, '<mark>', '</mark>', '…', 12) as snippet
       from messages_fts
       join messages m on m.id = messages_fts.ref_id
       join channels c on c.id = m.channel_id and c.deleted_at is null
       join channel_members cm on cm.channel_id = m.channel_id and cm.user_id = ?
      where messages_fts match ? and m.deleted_at is null
        and (? is null or c.project_id = ?)
      order by m.id desc
      limit ?`,
  )
    .bind(actor.id, ftsMatch(query), projectId ?? null, projectId ?? null, limit)
    .all<MessageSearchHit>();
  return results;
}
