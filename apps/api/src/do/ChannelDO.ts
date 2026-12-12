import type { ServerToClientFrame } from '@collab/shared';
import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env';
import type { ChannelMutationResult } from './types';

/** Member list cache TTL from `docs/REALTIME_CHAT.md` §2. */
export const CHANNEL_MEMBER_CACHE_TTL_MS = 60_000;

interface MemberCache {
  ids: string[];
  loadedAt: number;
}

/**
 * One Durable Object per channel (`idFromName(channelId)`). T041 provides the
 * membership cache and fan-out spine; message persistence arrives in T042.
 */
export class ChannelDO extends DurableObject<Env> {
  private readonly channelId: string;
  private members: MemberCache | null = null;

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
   * Delivery is scheduled with `waitUntil` so a writer whose `UserDO` awaits
   * this method cannot deadlock against its own inbound `send`.
   */
  async broadcast(
    frame: ServerToClientFrame,
    options: { exceptUserId?: string } = {},
  ): Promise<number> {
    const memberIds = await this.getMembers();
    const targets = memberIds.filter((id) => id !== options.exceptUserId);
    this.ctx.waitUntil(Promise.allSettled(targets.map((id) => this.userStub(id).send(frame))));
    return targets.length;
  }

  // Message methods land in T042. They validate and return `not_implemented`
  // so the WebSocket spine and client contract are already wired.

  async postMessage(
    _actorId: string,
    _input: {
      clientMsgId: string;
      body: string;
      attachmentFileIds?: string[];
      shareDocumentIds?: string[];
    },
  ): Promise<ChannelMutationResult> {
    return this.notImplemented('message.send');
  }

  async editMessage(
    _actorId: string,
    _input: { messageId: string; body: string },
  ): Promise<ChannelMutationResult> {
    return this.notImplemented('message.edit');
  }

  async deleteMessage(_actorId: string, _messageId: string): Promise<ChannelMutationResult> {
    return this.notImplemented('message.delete');
  }

  async setReaction(
    _actorId: string,
    _input: { messageId: string; emoji: string; on: boolean },
  ): Promise<ChannelMutationResult> {
    return this.notImplemented('reaction.set');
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

  private notImplemented(method: string): ChannelMutationResult {
    return {
      ok: false,
      error: { code: 'not_implemented', message: `${method} is implemented in T042` },
    };
  }

  private userStub(userId: string) {
    return this.env.USER_DO.get(this.env.USER_DO.idFromName(userId));
  }
}
