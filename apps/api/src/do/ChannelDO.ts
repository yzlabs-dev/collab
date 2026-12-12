import {
  AppError,
  createIdGenerator,
  type MessageDto,
  type MessageReactionState,
  type PollDto,
  type SendMessageInput,
  type ServerToClientFrame,
} from '@collab/shared';
import { and, eq, ne } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { DurableObject } from 'cloudflare:workers';
import { createDb, type Database } from '../db/client';
import {
  channelMembers,
  channels,
  messageReactions,
  messages,
  pollOptions,
  pollVotes,
  polls,
  projects,
  users,
  type ChannelRow,
  type MessageRow,
} from '../db/schema';
import type { Env } from '../env';
import type { ChannelMutationError, ChannelMutationResult } from './types';
import { consumeRateLimit, rateLimitPresets } from '../middleware/rateLimit';
import { canEditMessage, canModerateMessage, type Actor } from '../policy';
import { emitActivity, flushActivity } from '../services/activity';
import {
  attachmentStatements,
  attachmentsForMessage,
  prepareMessageAttachments,
} from '../services/attachments';
import { normalizeMessageBody, reactionsForMessage, toMessageDto } from '../services/messages';
import { loadPoll } from '../services/polls';
import { onChannelRead } from '../services/notifications/onChannelRead';
import {
  advanceReadPointer,
  unreadCountsForChannel,
  type UnreadCounts,
} from '../services/readState';
import {
  loadMessageMentionTokens,
  mentionNotificationRecipients,
  messageMentionDeleteStatement,
  messageMentionInsertStatements,
  prepareMentionActivities,
  validateMessageMentions,
} from '../services/mentions';

/** Member list cache TTL from `docs/REALTIME_CHAT.md` §2. */
export const CHANNEL_MEMBER_CACHE_TTL_MS = 60_000;

interface MemberCache {
  ids: string[];
  loadedAt: number;
}

/** Poll data supplied with a `kind = 'poll'` command result. */
export interface PollInput {
  question: string;
  options: string[];
  multiChoice: boolean;
  closesAt: number | null;
}

const MAX_POLL_OPTIONS = 10;
const MIN_POLL_OPTIONS = 2;
const MAX_POLL_DURATION_MS = 14 * 24 * 60 * 60 * 1000;

function normalizePollInput(input: PollInput, now: number): PollInput {
  const question = input.question.trim();
  const options = input.options.map((option) => option.trim());
  if (question.length === 0) {
    throw new AppError('validation_failed', 'The poll question cannot be empty', {
      field: 'poll',
    });
  }
  if (options.length < MIN_POLL_OPTIONS || options.length > MAX_POLL_OPTIONS) {
    throw new AppError(
      'validation_failed',
      `A poll needs ${MIN_POLL_OPTIONS} to ${MAX_POLL_OPTIONS} options`,
      { field: 'poll' },
    );
  }
  if (options.some((option) => option.length === 0)) {
    throw new AppError('validation_failed', 'Poll options cannot be empty', { field: 'poll' });
  }
  if (input.closesAt !== null) {
    if (input.closesAt <= now) {
      throw new AppError('validation_failed', 'The poll close time must be in the future', {
        field: 'poll',
      });
    }
    if (input.closesAt - now > MAX_POLL_DURATION_MS) {
      throw new AppError('validation_failed', 'Polls can stay open for at most 14 days', {
        field: 'poll',
      });
    }
  }
  return { question, options, multiChoice: input.multiChoice, closesAt: input.closesAt };
}

const ULID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Timestamp prefix of a ULID, used to seed the monotonic generator after a restart. */
function ulidTimestamp(id: string): number {
  let time = 0;
  for (const char of id.slice(0, 10)) {
    time = time * 32 + ULID_ALPHABET.indexOf(char);
  }
  return time;
}

/**
 * One Durable Object per channel (`idFromName(channelId)`). Single writer for
 * message ordering: mutations run through an in-memory promise chain, so two
 * concurrent sends can never interleave their id allocation and batch.
 */
export class ChannelDO extends DurableObject<Env> {
  private readonly channelId: string;
  private minTime = 0;
  private readonly ids = createIdGenerator({
    now: () => Math.max(Date.now(), this.minTime),
  });
  private members: MemberCache | null = null;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.channelId = ctx.id.name ?? '';
  }

  /** Member ids, served from the 60 s cache; D1 is queried when it is cold. */
  async getMembers(): Promise<string[]> {
    const now = Date.now();
    if (this.members && now - this.members.loadedAt < CHANNEL_MEMBER_CACHE_TTL_MS) {
      return this.members.ids;
    }
    const { results } = await this.env.DB.prepare(
      'select user_id from channel_members where channel_id = ? order by joined_at',
    )
      .bind(this.channelId)
      .all<{ user_id: string }>();
    const ids = results.map((row) => row.user_id);
    this.members = { ids, loadedAt: now };
    return ids;
  }

  /**
   * Drops the cache after a membership mutation and tells users who lost
   * access (`channel.removed`, `docs/REALTIME_CHAT.md` §9).
   */
  async invalidateMembers(removedUserIds: string[] = []): Promise<void> {
    this.members = null;
    await Promise.allSettled(
      removedUserIds.map((userId) =>
        this.userStub(userId).send({ t: 'channel.removed', channelId: this.channelId }),
      ),
    );
  }

  /** Removes one user from the cache and delivers `channel.removed`. */
  async evict(userId: string): Promise<void> {
    if (this.members) {
      this.members = {
        ids: this.members.ids.filter((id) => id !== userId),
        loadedAt: this.members.loadedAt,
      };
    }
    await this.userStub(userId).send({ t: 'channel.removed', channelId: this.channelId });
  }

  /**
   * Fans a frame out to every member's `UserDO`, optionally except one user.
   * By default delivery is scheduled with `waitUntil`; ordered message events
   * await it so every client sees the same sequence.
   */
  async broadcast(
    frame: ServerToClientFrame,
    options: { exceptUserId?: string; awaitDelivery?: boolean } = {},
  ): Promise<number> {
    const memberIds = await this.getMembers();
    const targets = memberIds.filter((id) => id !== options.exceptUserId);
    const deliveries = Promise.allSettled(targets.map((id) => this.userStub(id).send(frame)));
    if (options.awaitDelivery) {
      await deliveries;
    } else {
      this.ctx.waitUntil(deliveries);
    }
    return targets.length;
  }

  /**
   * Persists a message and fans it out. The duplicate check, rate limit and
   * D1 batch all run inside the serialized write chain; a failed batch throws
   * before anything is broadcast.
   */
  async postMessage(
    actorId: string,
    input: SendMessageInput,
    options: { skipRateLimit?: boolean; kind?: 'user' | 'system' | 'poll'; poll?: PollInput } = {},
  ): Promise<ChannelMutationResult<MessageDto>> {
    const kind = options.kind ?? 'user';
    return this.run(async () => {
      const channel = await this.requireWritableChannel(actorId);
      const db = createDb(this.env.DB);

      const duplicate = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.channelId, this.channelId),
            eq(messages.authorId, actorId),
            eq(messages.clientMsgId, input.clientMsgId),
          ),
        )
        .get();
      if (duplicate) {
        return toMessageDto(
          duplicate,
          await reactionsForMessage(db, duplicate.id),
          await attachmentsForMessage(db, duplicate.id),
          duplicate.kind === 'poll' ? await loadPoll(db, duplicate.id, actorId) : null,
        );
      }

      const actor: Actor = { id: actorId, role: 'member' };
      if ((input.shareDocumentIds?.length ?? 0) > 0) {
        const user = await db
          .select({ role: users.role })
          .from(users)
          .where(eq(users.id, actorId))
          .get();
        if (!user) throw new AppError('not_found');
        actor.role = user.role;
      }
      // System messages are server-authored: they carry no attachments and
      // skip mention validation/notifications. The invoker is only the author.
      const attachments =
        kind === 'system' || kind === 'poll'
          ? { dtos: [], rows: [] }
          : await prepareMessageAttachments(db, actor, channel, input);
      if (kind === 'poll' && !options.poll) {
        throw new AppError('validation_failed', 'Poll data is required', { field: 'poll' });
      }
      const body = normalizeMessageBody(input.body, attachments.dtos.length > 0);
      const mention =
        kind === 'system'
          ? { tokens: [], memberIds: [] }
          : await validateMessageMentions(db, channel, actorId, body);

      if (!options.skipRateLimit) {
        const decision = await consumeRateLimit(
          this.env.KV,
          rateLimitPresets.messages,
          `user:${actorId}`,
        );
        if (!decision.allowed) {
          throw new AppError('rate_limited', 'Too many messages', {
            retryAfter: decision.retryAfter,
          });
        }
      }

      if (channel.lastMessageId) {
        this.minTime = Math.max(this.minTime, ulidTimestamp(channel.lastMessageId) + 1);
      }
      const now = Date.now();
      const id = this.ids.ulid();
      const row = {
        id,
        channelId: this.channelId,
        authorId: actorId,
        kind,
        body,
        clientMsgId: input.clientMsgId,
        createdAt: now,
        editedAt: null,
        deletedAt: null,
      };
      const statements: BatchItem<'sqlite'>[] = [
        db.insert(messages).values(row),
        ...attachmentStatements(db, id, attachments.rows),
        ...messageMentionInsertStatements(db, id, mention.tokens),
      ];
      if (kind === 'poll' && options.poll) {
        const poll = normalizePollInput(options.poll, now);
        const pollId = this.ids.ulid();
        statements.push(
          db.insert(polls).values({
            id: pollId,
            messageId: id,
            question: poll.question,
            multiChoice: poll.multiChoice,
            closesAt: poll.closesAt,
            closedAt: null,
            createdBy: actorId,
          }),
        );
        for (const [position, label] of poll.options.entries()) {
          statements.push(
            db.insert(pollOptions).values({
              id: this.ids.ulid(),
              pollId,
              label,
              position,
            }),
          );
        }
      }
      statements.push(
        db
          .update(channels)
          .set({ lastMessageId: id, updatedAt: now })
          .where(eq(channels.id, this.channelId)),
      );

      const activityIds: string[] = [];
      if (channel.kind === 'dm' && kind === 'user') {
        const recipient = await db
          .select({ userId: channelMembers.userId })
          .from(channelMembers)
          .where(
            and(eq(channelMembers.channelId, this.channelId), ne(channelMembers.userId, actorId)),
          )
          .get();
        if (recipient) {
          const activity = emitActivity(this.env, undefined, {
            type: 'dm.message',
            actorId,
            entityType: 'message',
            entityId: id,
            audience: 'user',
            audienceUserId: recipient.userId,
            payload: { channelId: this.channelId, messageId: id },
          });
          statements.push(activity.insert);
          activityIds.push(activity.id);
        }
      }

      const recipients = mentionNotificationRecipients(mention.memberIds, mention.tokens, actorId);
      for (const activity of prepareMentionActivities(this.env, {
        messageId: id,
        channelId: this.channelId,
        actorId,
        recipients,
      })) {
        statements.push(activity.insert);
        activityIds.push(activity.id);
      }

      await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
      if (activityIds.length > 0) {
        this.ctx.waitUntil(flushActivity(this.env, undefined, activityIds));
      }

      const dto = toMessageDto(
        row,
        [],
        attachments.dtos,
        kind === 'poll' ? await loadPoll(db, id, actorId) : null,
      );
      await this.broadcast({ t: 'message.created', message: dto }, { awaitDelivery: true });
      // Unread counters are per recipient; refresh them without blocking the
      // sender (`docs/REALTIME_CHAT.md` §4 `unread.updated`).
      this.ctx.waitUntil(this.fanoutUnread(actorId));
      return dto;
    });
  }

  /** Edits a live message. Only its author may do so. */
  async editMessage(
    actorId: string,
    input: { messageId: string; body: string },
  ): Promise<ChannelMutationResult<MessageDto>> {
    return this.run(async () => {
      const channel = await this.requireWritableChannel(actorId);
      const db = createDb(this.env.DB);
      const row = await this.messageRow(db, input.messageId);
      if (!row || row.deletedAt !== null) throw new AppError('not_found');
      if (row.kind === 'poll') {
        throw new AppError('forbidden', 'Polls cannot be edited after creation');
      }
      if (!canEditMessage({ id: actorId }, row)) throw new AppError('forbidden');

      const attachments = await attachmentsForMessage(db, row.id);
      const body = normalizeMessageBody(input.body, attachments.length > 0);
      const previousMentions = await loadMessageMentionTokens(db, row.id);
      const mention = await validateMessageMentions(db, channel, actorId, body);
      const now = Date.now();
      const statements: BatchItem<'sqlite'>[] = [
        db
          .update(messages)
          .set({ body, editedAt: now })
          .where(and(eq(messages.id, row.id), eq(messages.channelId, this.channelId))),
        messageMentionDeleteStatement(db, row.id),
        ...messageMentionInsertStatements(db, row.id, mention.tokens),
      ];

      const activityIds: string[] = [];
      const recipients = mentionNotificationRecipients(
        mention.memberIds,
        mention.tokens,
        actorId,
        previousMentions,
      );
      for (const activity of prepareMentionActivities(this.env, {
        messageId: row.id,
        channelId: this.channelId,
        actorId,
        recipients,
      })) {
        statements.push(activity.insert);
        activityIds.push(activity.id);
      }
      await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
      if (activityIds.length > 0) {
        this.ctx.waitUntil(flushActivity(this.env, undefined, activityIds));
      }

      const updated = { ...row, body, editedAt: now };
      const dto = toMessageDto(updated, await reactionsForMessage(db, row.id), attachments);
      await this.broadcast({ t: 'message.updated', message: dto }, { awaitDelivery: true });
      return dto;
    });
  }

  /** Soft deletes a message; idempotent and author or non-DM admin only. */
  async deleteMessage(
    actorId: string,
    messageId: string,
  ): Promise<ChannelMutationResult<MessageDto>> {
    return this.run(async () => {
      const channel = await this.requireWritableChannel(actorId);
      const db = createDb(this.env.DB);
      const row = await this.messageRow(db, messageId);
      if (!row) throw new AppError('not_found');

      const user = await db
        .select({ role: users.role })
        .from(users)
        .where(eq(users.id, actorId))
        .get();
      if (!user) throw new AppError('not_found');
      const actor: Actor = { id: actorId, role: user.role };
      if (!canModerateMessage(actor, row, channel)) throw new AppError('forbidden');
      if (row.deletedAt !== null) return toMessageDto(row);

      const now = Date.now();
      await db.batch([
        db
          .update(messages)
          .set({ body: '', deletedAt: now })
          .where(and(eq(messages.id, row.id), eq(messages.channelId, this.channelId))),
        db.delete(messageReactions).where(eq(messageReactions.messageId, row.id)),
      ]);

      const dto = toMessageDto({ ...row, body: '', deletedAt: now });
      await this.broadcast({ t: 'message.updated', message: dto }, { awaitDelivery: true });
      return dto;
    });
  }

  /** Adds or removes one reaction and broadcasts the full set. */
  async setReaction(
    actorId: string,
    input: { messageId: string; emoji: string; on: boolean },
  ): Promise<ChannelMutationResult<MessageReactionState>> {
    return this.run(async () => {
      await this.requireWritableChannel(actorId);
      const emoji = input.emoji.trim();
      if (emoji.length === 0 || emoji.length > 64) {
        throw new AppError('validation_failed', 'Invalid reaction emoji', { field: 'emoji' });
      }

      const db = createDb(this.env.DB);
      const row = await this.messageRow(db, input.messageId);
      if (!row || row.deletedAt !== null) throw new AppError('not_found');

      if (input.on) {
        await db
          .insert(messageReactions)
          .values({
            messageId: row.id,
            userId: actorId,
            emoji,
            createdAt: Date.now(),
          })
          .onConflictDoNothing();
      } else {
        await db
          .delete(messageReactions)
          .where(
            and(
              eq(messageReactions.messageId, row.id),
              eq(messageReactions.userId, actorId),
              eq(messageReactions.emoji, emoji),
            ),
          );
      }

      const state: MessageReactionState = {
        channelId: this.channelId,
        messageId: row.id,
        reactions: await reactionsForMessage(db, row.id),
      };
      await this.broadcast({ t: 'reaction.updated', ...state }, { awaitDelivery: true });
      return state;
    });
  }

  /**
   * Moves the member's read pointer forward, then broadcasts `read.updated`,
   * pushes `unread.updated` back to the actor's devices and marks related
   * mention/DM notifications read (`docs/REALTIME_CHAT.md` §5). The guarded
   * pointer update and the `ChannelDO` write chain make concurrent devices
   * monotonic.
   */
  async markRead(
    actorId: string,
    input: { channelId: string; messageId: string },
  ): Promise<ChannelMutationResult<UnreadCounts>> {
    return this.run(async () => {
      const result = await advanceReadPointer(this.env, actorId, this.channelId, input.messageId);
      const counts: UnreadCounts = {
        unreadCount: result.unreadCount,
        mentionCount: result.mentionCount,
      };
      if (!result.advanced) return counts;

      await Promise.all([
        this.broadcast(
          {
            t: 'read.updated',
            channelId: this.channelId,
            userId: actorId,
            messageId: input.messageId,
          },
          { awaitDelivery: true },
        ),
        this.userStub(actorId).send({ t: 'unread.updated', channelId: this.channelId, ...counts }),
        onChannelRead(this.env, actorId, this.channelId, input.messageId),
      ]);
      return counts;
    });
  }

  /**
   * Relays an ephemeral typing frame to the other members. Nothing is
   * persisted, and a non-member is silently ignored (`REALTIME_CHAT.md` §5).
   */
  async typing(
    actorId: string,
    input: { channelId: string; state: 'start' | 'stop' },
  ): Promise<ChannelMutationResult> {
    try {
      const member = await this.env.DB.prepare(
        `select 1 as member
           from channel_members cm
           join channels c on c.id = cm.channel_id and c.deleted_at is null
          where cm.channel_id = ? and cm.user_id = ?`,
      )
        .bind(this.channelId, actorId)
        .first<{ member: number }>();
      if (!member) return { ok: true };

      await this.broadcast(
        {
          t: 'typing',
          channelId: this.channelId,
          userId: actorId,
          state: input.state,
        },
        { exceptUserId: actorId },
      );
      return { ok: true };
    } catch (error) {
      return this.failure(error);
    }
  }

  /** Replaces one user's votes; a single-choice poll accepts at most one. */
  async castVote(
    actorId: string,
    input: { pollId: string; optionIds: string[] },
  ): Promise<ChannelMutationResult<PollDto>> {
    return this.run(async () => {
      await this.requireWritableChannel(actorId);
      const db = createDb(this.env.DB);
      const poll = await db
        .select({
          id: polls.id,
          messageId: polls.messageId,
          multiChoice: polls.multiChoice,
          closesAt: polls.closesAt,
          closedAt: polls.closedAt,
          channelId: messages.channelId,
          deletedAt: messages.deletedAt,
        })
        .from(polls)
        .innerJoin(messages, eq(messages.id, polls.messageId))
        .where(eq(polls.id, input.pollId))
        .get();
      if (!poll || poll.channelId !== this.channelId || poll.deletedAt !== null) {
        throw new AppError('not_found');
      }
      const now = Date.now();
      if (poll.closedAt !== null || (poll.closesAt !== null && poll.closesAt <= now)) {
        throw new AppError('poll_closed');
      }

      const optionIds = [...new Set(input.optionIds)];
      const options = await db
        .select({ id: pollOptions.id })
        .from(pollOptions)
        .where(eq(pollOptions.pollId, poll.id));
      const valid = new Set(options.map((option) => option.id));
      if (optionIds.some((id) => !valid.has(id))) {
        throw new AppError('validation_failed', 'That option is not part of this poll', {
          field: 'optionIds',
        });
      }
      if (!poll.multiChoice && optionIds.length > 1) {
        throw new AppError('validation_failed', 'This poll allows one choice', {
          field: 'optionIds',
        });
      }

      const remove = db
        .delete(pollVotes)
        .where(and(eq(pollVotes.pollId, poll.id), eq(pollVotes.userId, actorId)));
      if (optionIds.length === 0) {
        await remove;
      } else {
        await db.batch([
          remove,
          ...optionIds.map((optionId) =>
            db
              .insert(pollVotes)
              .values({ pollId: poll.id, optionId, userId: actorId, createdAt: now }),
          ),
        ]);
      }

      const viewerPoll = await loadPoll(db, poll.messageId, actorId);
      const broadcastPoll = await loadPoll(db, poll.messageId, null);
      if (viewerPoll && broadcastPoll) {
        await this.broadcast({
          t: 'poll.updated',
          channelId: this.channelId,
          messageId: poll.messageId,
          poll: broadcastPoll,
        });
        return viewerPoll;
      }
      throw new AppError('internal');
    });
  }

  /** Closes a poll; the creator or an admin may do so. Idempotent. */
  async closePoll(
    actorId: string,
    role: 'admin' | 'member',
    pollId: string,
  ): Promise<ChannelMutationResult<PollDto>> {
    return this.run(async () => {
      await this.requireWritableChannel(actorId);
      const db = createDb(this.env.DB);
      const poll = await db
        .select({
          id: polls.id,
          messageId: polls.messageId,
          createdBy: polls.createdBy,
          closedAt: polls.closedAt,
          channelId: messages.channelId,
          deletedAt: messages.deletedAt,
        })
        .from(polls)
        .innerJoin(messages, eq(messages.id, polls.messageId))
        .where(eq(polls.id, pollId))
        .get();
      if (!poll || poll.channelId !== this.channelId || poll.deletedAt !== null) {
        throw new AppError('not_found');
      }
      if (poll.createdBy !== actorId && role !== 'admin') {
        throw new AppError('forbidden', 'Only the poll creator or an admin can close it');
      }
      if (poll.closedAt === null) {
        await db.update(polls).set({ closedAt: Date.now() }).where(eq(polls.id, poll.id));
        const broadcastPoll = await loadPoll(db, poll.messageId, null);
        if (broadcastPoll) {
          await this.broadcast({
            t: 'poll.updated',
            channelId: this.channelId,
            messageId: poll.messageId,
            poll: broadcastPoll,
          });
        }
      }
      const viewerPoll = await loadPoll(db, poll.messageId, actorId);
      if (!viewerPoll) throw new AppError('internal');
      return viewerPoll;
    });
  }

  /** Re-broadcasts one poll after the cron closes it. */
  async publishPoll(pollId: string): Promise<void> {
    const db = createDb(this.env.DB);
    const poll = await db
      .select({ messageId: polls.messageId, channelId: messages.channelId })
      .from(polls)
      .innerJoin(messages, eq(messages.id, polls.messageId))
      .where(and(eq(polls.id, pollId), eq(messages.channelId, this.channelId)))
      .get();
    if (!poll) return;
    const broadcastPoll = await loadPoll(db, poll.messageId, null);
    if (!broadcastPoll) return;
    await this.broadcast({
      t: 'poll.updated',
      channelId: this.channelId,
      messageId: poll.messageId,
      poll: broadcastPoll,
    });
  }

  private run<T>(operation: () => Promise<T>): Promise<ChannelMutationResult<T>> {
    const task = this.writeChain.then(operation, operation);
    this.writeChain = task.then(
      () => undefined,
      () => undefined,
    );
    return task.then(
      (data) => ({ ok: true, data }),
      (error: unknown) => this.failure(error),
    );
  }

  private failure(error: unknown): { ok: false; error: ChannelMutationError } {
    if (error instanceof AppError) {
      const details = error.details;
      const retryAfter =
        details !== null &&
        typeof details === 'object' &&
        'retryAfter' in details &&
        typeof details.retryAfter === 'number'
          ? details.retryAfter
          : undefined;
      return {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          ...(details === undefined ? {} : { details }),
          ...(retryAfter === undefined ? {} : { retryAfter }),
        },
      };
    }
    return { ok: false, error: { code: 'internal', message: 'Could not save the change' } };
  }

  /**
   * Membership is checked against D1 on every mutation (the cache is only a
   * fan-out optimization), so a removed member is rejected immediately.
   */
  private async requireWritableChannel(actorId: string): Promise<ChannelRow> {
    const db = createDb(this.env.DB);
    const channel = await db.select().from(channels).where(eq(channels.id, this.channelId)).get();
    if (!channel || channel.deletedAt !== null) throw new AppError('not_found');

    const member = await db
      .select({ userId: channelMembers.userId })
      .from(channelMembers)
      .where(and(eq(channelMembers.channelId, this.channelId), eq(channelMembers.userId, actorId)))
      .get();
    if (!member) throw new AppError('not_found');

    if (channel.archivedAt !== null) {
      throw new AppError('conflict', 'This channel is archived');
    }
    if (channel.projectId) {
      const project = await db
        .select({ status: projects.status })
        .from(projects)
        .where(eq(projects.id, channel.projectId))
        .get();
      if (!project) throw new AppError('not_found');
      if (project.status === 'archived') throw new AppError('project_archived');
    }
    return channel;
  }

  /** Sends fresh unread counters to every member except the author. */
  private async fanoutUnread(authorId: string): Promise<void> {
    const memberIds = await this.getMembers();
    await Promise.allSettled(
      memberIds
        .filter((userId) => userId !== authorId)
        .map(async (userId) => {
          const counts = await unreadCountsForChannel(this.env, userId, this.channelId);
          await this.userStub(userId).send({
            t: 'unread.updated',
            channelId: this.channelId,
            ...counts,
          });
        }),
    );
  }

  private async messageRow(db: Database, messageId: string): Promise<MessageRow | undefined> {
    return db
      .select()
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.channelId, this.channelId)))
      .get();
  }

  private notImplemented(method: string): ChannelMutationResult {
    return {
      ok: false,
      error: { code: 'not_implemented', message: `${method} is not implemented yet` },
    };
  }

  private userStub(userId: string) {
    return this.env.USER_DO.get(this.env.USER_DO.idFromName(userId));
  }
}
