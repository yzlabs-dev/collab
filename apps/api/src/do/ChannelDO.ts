import {
  AppError,
  createIdGenerator,
  type MessageDto,
  type MessageReactionState,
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

/** Member list cache TTL from `docs/REALTIME_CHAT.md` §2. */
export const CHANNEL_MEMBER_CACHE_TTL_MS = 60_000;

interface MemberCache {
  ids: string[];
  loadedAt: number;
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
    options: { skipRateLimit?: boolean } = {},
  ): Promise<ChannelMutationResult<MessageDto>> {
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
      const attachments = await prepareMessageAttachments(db, actor, channel, input);
      const body = normalizeMessageBody(input.body, attachments.dtos.length > 0);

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
        kind: 'user' as const,
        body,
        clientMsgId: input.clientMsgId,
        createdAt: now,
        editedAt: null,
        deletedAt: null,
      };
      const statements: BatchItem<'sqlite'>[] = [
        db.insert(messages).values(row),
        ...attachmentStatements(db, id, attachments.rows),
        db
          .update(channels)
          .set({ lastMessageId: id, updatedAt: now })
          .where(eq(channels.id, this.channelId)),
      ];

      let activityId: string | null = null;
      if (channel.kind === 'dm') {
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
          activityId = activity.id;
        }
      }

      await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
      if (activityId) {
        this.ctx.waitUntil(flushActivity(this.env, undefined, [activityId]));
      }

      const dto = toMessageDto(row, [], attachments.dtos);
      await this.broadcast({ t: 'message.created', message: dto }, { awaitDelivery: true });
      return dto;
    });
  }

  /** Edits a live message. Only its author may do so. */
  async editMessage(
    actorId: string,
    input: { messageId: string; body: string },
  ): Promise<ChannelMutationResult<MessageDto>> {
    return this.run(async () => {
      await this.requireWritableChannel(actorId);
      const db = createDb(this.env.DB);
      const row = await this.messageRow(db, input.messageId);
      if (!row || row.deletedAt !== null) throw new AppError('not_found');
      if (!canEditMessage({ id: actorId }, row)) throw new AppError('forbidden');

      const attachments = await attachmentsForMessage(db, row.id);
      const body = normalizeMessageBody(input.body, attachments.length > 0);
      const now = Date.now();
      await db
        .update(messages)
        .set({ body, editedAt: now })
        .where(and(eq(messages.id, row.id), eq(messages.channelId, this.channelId)));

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

  async markRead(
    _actorId: string,
    _input: { channelId: string; messageId: string },
  ): Promise<ChannelMutationResult> {
    return this.notImplemented('read');
  }

  async typing(
    _actorId: string,
    _input: { channelId: string; state: 'start' | 'stop' },
  ): Promise<ChannelMutationResult> {
    return this.notImplemented('typing');
  }

  async castVote(
    _actorId: string,
    _input: { pollId: string; optionIds: string[] },
  ): Promise<ChannelMutationResult> {
    return this.notImplemented('poll.vote');
  }

  async closePoll(_actorId: string, _pollId: string): Promise<ChannelMutationResult> {
    return this.notImplemented('poll.close');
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
      return { ok: false, error: { code: error.code, message: error.message } };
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
