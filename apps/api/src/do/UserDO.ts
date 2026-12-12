import {
  AppError,
  WS_CLOSE_CODES,
  createIdGenerator,
  parseClientFrame,
  type ClientToServerFrame,
  type FrameParseFailure,
  type PresenceState,
  type ServerToClientFrame,
  type WsNotificationDto,
} from '@collab/shared';
import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env';
import { readTrustedRequest } from './headers';
import type { ChannelMutationResult, UserPresence } from './types';
import { executeCommand, loadCommandActor } from '../services/commands';
import { findMessageChannelId } from '../services/messages';
import { voteOnPoll } from '../services/polls';

/** A socket is presence-active while it reported activity in this window. */
export const PRESENCE_ACTIVE_WINDOW_MS = 60_000;

/** The KV presence index lets `ready` include other users without cross-DO RPC. */
const PRESENCE_INDEX_TTL_SECONDS = 300;
const PRESENCE_INDEX_REFRESH_MS = 60_000;

const ids = createIdGenerator();

/** Metadata persisted on each hibernatable socket (`docs/REALTIME_CHAT.md` §2). */
export interface UserSocketAttachment {
  connId: string;
  sessionId: string;
  deviceLabel: string;
  state: 'active' | 'idle';
  lastActiveAt: number;
}

function attachmentOf(ws: WebSocket): UserSocketAttachment | null {
  const value = ws.deserializeAttachment() as UserSocketAttachment | null;
  return value && typeof value.connId === 'string' ? value : null;
}

function presenceKey(userId: string): string {
  return `presence:${userId}`;
}

/**
 * One Durable Object per user (`idFromName(userId)`). Owns that user's live
 * sockets through the WebSocket Hibernation API, computes presence, and routes
 * validated frames to `ChannelDO`. The Worker must forward upgrades with the
 * trusted headers from `./headers`.
 */
export class UserDO extends DurableObject<Env> {
  private userId: string;
  /** Sockets this DO is closing; filtered from presence until they are gone. */
  private readonly closingConnIds = new Set<string>();
  private presenceIndexRefreshedAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.userId = ctx.id.name ?? '';
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket upgrade required', { status: 426 });
    }

    const trusted = readTrustedRequest(request);
    if (!trusted) {
      return new Response('Missing trusted identity headers', { status: 401 });
    }
    if (this.userId && trusted.userId !== this.userId) {
      return new Response('Identity mismatch', { status: 403 });
    }
    this.userId = trusted.userId;

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const attachment: UserSocketAttachment = {
      connId: ids.ulid(),
      sessionId: trusted.sessionId,
      deviceLabel: trusted.deviceLabel,
      state: 'active',
      lastActiveAt: Date.now(),
    };
    server.serializeAttachment(attachment);
    this.ctx.acceptWebSocket(server);

    await this.publishPresence();
    await this.schedulePresenceAlarm();

    const presence = await this.presenceSnapshot();
    this.sendFrame(server, {
      t: 'ready',
      userId: this.userId,
      serverTime: Date.now(),
      presence,
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') {
      await this.rejectFrame(ws, {
        reason: 'invalid_frame',
        message: 'Binary frames are not supported',
      });
      return;
    }

    const parsed = parseClientFrame(message);
    if (!parsed.ok) {
      await this.rejectFrame(ws, parsed.failure);
      return;
    }

    const frame = parsed.frame;
    if (frame.t === 'presence.set') {
      const attachment = attachmentOf(ws);
      if (attachment) {
        attachment.state = frame.state;
        attachment.lastActiveAt = Date.now();
        ws.serializeAttachment(attachment);
        await this.publishPresence();
        await this.schedulePresenceAlarm();
      }
      return;
    }

    this.touch(ws);

    if (frame.t === 'ping') {
      this.sendFrame(ws, { t: 'pong' });
      return;
    }

    await this.routeFrame(ws, frame);
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    const attachment = attachmentOf(ws);
    if (attachment) {
      this.closingConnIds.add(attachment.connId);
    }
    try {
      ws.close(code, reason);
    } catch {
      // The socket may already be closed by the peer.
    }
    await this.publishPresence();
    await this.schedulePresenceAlarm();
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    const attachment = attachmentOf(ws);
    if (attachment) {
      this.closingConnIds.add(attachment.connId);
    }
    await this.publishPresence();
  }

  override async alarm(): Promise<void> {
    await this.publishPresence();
    await this.schedulePresenceAlarm();
  }

  /**
   * `notification pipeline`: true when a socket reported activity within
   * `PRESENCE_ACTIVE_WINDOW_MS`. Idle sockets do not suppress web push
   * (`docs/NOTIFICATIONS_AND_EVENTS.md` §5.2).
   */
  async hasActiveClient(): Promise<boolean> {
    return this.computePresence() === 'active';
  }

  /** Sends one server frame to every live socket; returns the socket count. */
  async send(frame: ServerToClientFrame): Promise<number> {
    const sockets = this.liveSockets();
    for (const { ws } of sockets) {
      this.sendFrame(ws, frame);
    }
    return sockets.length;
  }

  /** Delivers one notification to every live socket (`notification.created`). */
  async notify(notification: WsNotificationDto): Promise<number> {
    return this.send({ t: 'notification.created', notification });
  }

  /** Current presence derived from the sockets. */
  async getPresence(): Promise<UserPresence> {
    return this.computePresence();
  }

  /**
   * Closes only the sockets belonging to `sessionId`, sending
   * `session.revoked` first (`docs/REALTIME_CHAT.md` §4).
   */
  async disconnectSession(sessionId: string): Promise<number> {
    let closed = 0;
    for (const { ws, attachment } of this.liveSockets()) {
      if (attachment.sessionId !== sessionId) {
        continue;
      }
      this.sendFrame(ws, { t: 'session.revoked' });
      this.closingConnIds.add(attachment.connId);
      ws.close(WS_CLOSE_CODES.sessionRevoked, 'session_revoked');
      closed += 1;
    }
    if (closed > 0) {
      await this.publishPresence();
      await this.schedulePresenceAlarm();
    }
    return closed;
  }

  /** Closes every socket after a user is disabled. */
  async disconnectAll(): Promise<number> {
    let closed = 0;
    for (const { ws, attachment } of this.liveSockets()) {
      this.sendFrame(ws, { t: 'session.revoked' });
      this.closingConnIds.add(attachment.connId);
      ws.close(WS_CLOSE_CODES.sessionRevoked, 'session_revoked');
      closed += 1;
    }
    if (closed > 0) {
      await this.publishPresence();
      await this.schedulePresenceAlarm();
    }
    return closed;
  }

  private liveSockets(): { ws: WebSocket; attachment: UserSocketAttachment }[] {
    const sockets: { ws: WebSocket; attachment: UserSocketAttachment }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = attachmentOf(ws);
      if (!attachment || this.closingConnIds.has(attachment.connId)) {
        continue;
      }
      sockets.push({ ws, attachment });
    }
    return sockets;
  }

  private computePresence(): PresenceState {
    const sockets = this.liveSockets();
    if (sockets.length === 0) {
      return 'offline';
    }
    const now = Date.now();
    const active = sockets.some(
      ({ attachment }) =>
        attachment.state === 'active' && now - attachment.lastActiveAt < PRESENCE_ACTIVE_WINDOW_MS,
    );
    return active ? 'active' : 'idle';
  }

  private touch(ws: WebSocket): void {
    const attachment = attachmentOf(ws);
    if (!attachment) {
      return;
    }
    attachment.lastActiveAt = Date.now();
    ws.serializeAttachment(attachment);
    this.ctx.waitUntil(this.schedulePresenceAlarm());
    this.ctx.waitUntil(this.refreshPresenceIndex(attachment.state === 'active'));
  }

  /**
   * Publishes a presence transition: persists the last published state, writes
   * the KV snapshot index, and schedules the direct `UserDO` fan-out. The
   * fan-out is not awaited so two sockets connecting at once cannot deadlock.
   */
  private async publishPresence(): Promise<UserPresence> {
    const state = this.computePresence();
    const previous = await this.ctx.storage.get<UserPresence>('presence');
    if (previous === state) {
      if (state !== 'offline') {
        await this.indexPresence(state);
      }
      return state;
    }

    await this.ctx.storage.put('presence', state);
    await this.indexPresence(state);
    this.ctx.waitUntil(this.fanoutPresence(state));
    return state;
  }

  private async indexPresence(state: UserPresence): Promise<void> {
    if (!this.userId) {
      return;
    }
    this.presenceIndexRefreshedAt = Date.now();
    if (state === 'offline') {
      await this.env.KV.delete(presenceKey(this.userId));
    } else {
      await this.env.KV.put(presenceKey(this.userId), state, {
        expirationTtl: PRESENCE_INDEX_TTL_SECONDS,
      });
    }
  }

  private async refreshPresenceIndex(active: boolean): Promise<void> {
    if (!active || !this.userId) {
      return;
    }
    if (Date.now() - this.presenceIndexRefreshedAt < PRESENCE_INDEX_REFRESH_MS) {
      return;
    }
    this.presenceIndexRefreshedAt = Date.now();
    await this.env.KV.put(presenceKey(this.userId), 'active', {
      expirationTtl: PRESENCE_INDEX_TTL_SECONDS,
    });
  }

  private async fanoutPresence(state: UserPresence): Promise<void> {
    const userIds = await this.activeUserIds();
    await Promise.allSettled(
      userIds
        .filter((id) => id !== this.userId)
        .map((id) => this.userStub(id).send({ t: 'presence.updated', userId: this.userId, state })),
    );
  }

  /** Snapshot for `ready`: all active users, from the KV presence index. */
  private async presenceSnapshot(): Promise<{ userId: string; state: UserPresence }[]> {
    const ids = await this.activeUserIds();
    return Promise.all(
      ids.map(async (userId) => {
        if (userId === this.userId) {
          return { userId, state: this.computePresence() };
        }
        const indexed = await this.env.KV.get(presenceKey(userId));
        const state: UserPresence =
          indexed === 'active' || indexed === 'idle' ? indexed : 'offline';
        return { userId, state };
      }),
    );
  }

  private async activeUserIds(): Promise<string[]> {
    const { results } = await this.env.DB.prepare(
      "select id from users where status = 'active' order by created_at limit 100",
    ).all<{ id: string }>();
    return results.map((row) => row.id);
  }

  private async schedulePresenceAlarm(): Promise<void> {
    const now = Date.now();
    let next: number | null = null;
    for (const { attachment } of this.liveSockets()) {
      if (attachment.state !== 'active') {
        continue;
      }
      const at = attachment.lastActiveAt + PRESENCE_ACTIVE_WINDOW_MS;
      if (at > now && (next === null || at < next)) {
        next = at;
      }
    }
    if (next === null) {
      return;
    }
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > next) {
      await this.ctx.storage.setAlarm(next);
    }
  }

  private async rejectFrame(ws: WebSocket, failure: FrameParseFailure): Promise<void> {
    const attachment = attachmentOf(ws);
    if (attachment) {
      this.closingConnIds.add(attachment.connId);
    }
    this.sendFrame(ws, {
      t: 'error',
      code: failure.reason === 'too_large' ? 'payload_too_large' : 'validation_failed',
      message: failure.message.slice(0, 500),
    });
    ws.close(WS_CLOSE_CODES.protocolViolation, 'protocol_violation');
    await this.publishPresence();
  }

  private sendFrame(ws: WebSocket, frame: ServerToClientFrame): void {
    try {
      ws.send(JSON.stringify(frame));
    } catch {
      // A socket that is already closing drops the frame; the peer reconnects.
    }
  }

  private channelStub(channelId: string) {
    return this.env.CHANNEL_DO.get(this.env.CHANNEL_DO.idFromName(channelId));
  }

  private userStub(userId: string) {
    return this.env.USER_DO.get(this.env.USER_DO.idFromName(userId));
  }

  private ackNotFound(ws: WebSocket, id: string): void {
    this.ack(ws, id, { ok: false, error: { code: 'not_found', message: 'Not found' } });
  }

  private ack(ws: WebSocket, id: string, result: ChannelMutationResult): void {
    const frame: ServerToClientFrame = result.ok
      ? result.data === undefined
        ? { t: 'ack', id, ok: true }
        : { t: 'ack', id, ok: true, data: result.data }
      : { t: 'ack', id, ok: false, error: result.error };
    this.sendFrame(ws, frame);
  }

  private async routeFrame(ws: WebSocket, frame: ClientToServerFrame): Promise<void> {
    switch (frame.t) {
      case 'message.send': {
        const result = await this.channelStub(frame.channelId).postMessage(this.userId, {
          clientMsgId: frame.clientMsgId,
          body: frame.body,
          attachmentFileIds: frame.attachmentFileIds,
          shareDocumentIds: frame.shareDocumentIds,
        });
        this.ack(ws, frame.id, result);
        return;
      }
      case 'message.edit': {
        // Message-scoped frames carry no channel id: resolve it from D1 first.
        const channelId = await findMessageChannelId(this.env, frame.messageId);
        if (!channelId) {
          this.ackNotFound(ws, frame.id);
          return;
        }
        const result = await this.channelStub(channelId).editMessage(this.userId, {
          messageId: frame.messageId,
          body: frame.body,
        });
        this.ack(ws, frame.id, result);
        return;
      }
      case 'message.delete': {
        const channelId = await findMessageChannelId(this.env, frame.messageId);
        if (!channelId) {
          this.ackNotFound(ws, frame.id);
          return;
        }
        const result = await this.channelStub(channelId).deleteMessage(
          this.userId,
          frame.messageId,
        );
        this.ack(ws, frame.id, result);
        return;
      }
      case 'reaction.set': {
        const channelId = await findMessageChannelId(this.env, frame.messageId);
        if (!channelId) {
          this.ackNotFound(ws, frame.id);
          return;
        }
        const result = await this.channelStub(channelId).setReaction(this.userId, {
          messageId: frame.messageId,
          emoji: frame.emoji,
          on: frame.on,
        });
        this.ack(ws, frame.id, result);
        return;
      }
      case 'typing': {
        await this.channelStub(frame.channelId).typing(this.userId, {
          channelId: frame.channelId,
          state: frame.state,
        });
        return;
      }
      case 'read': {
        await this.channelStub(frame.channelId).markRead(this.userId, {
          channelId: frame.channelId,
          messageId: frame.messageId,
        });
        return;
      }
      case 'command.run': {
        try {
          const actor = await loadCommandActor(this.env, this.userId);
          const result = await executeCommand(
            this.env,
            actor,
            frame.channelId,
            frame.name,
            frame.rawArgs,
            frame.clientMsgId,
          );
          if (result.kind === 'ephemeral') {
            this.sendFrame(ws, {
              t: 'command.result',
              id: frame.id,
              kind: 'ephemeral',
              text: result.text,
            });
          }
          this.ack(ws, frame.id, { ok: true, data: result });
        } catch (error) {
          if (error instanceof AppError) {
            this.ack(ws, frame.id, {
              ok: false,
              error: { code: error.code, message: error.message },
            });
          } else {
            this.ack(ws, frame.id, {
              ok: false,
              error: { code: 'internal', message: 'Could not run the command' },
            });
          }
        }
        return;
      }
      case 'poll.vote': {
        // The channel DO is keyed by channel, not poll; the service resolves it.
        try {
          const poll = await voteOnPoll(
            this.env,
            { id: this.userId, role: 'member' },
            frame.pollId,
            frame.optionIds,
          );
          this.ack(ws, frame.id, { ok: true, data: poll });
        } catch (error) {
          if (error instanceof AppError) {
            this.ack(ws, frame.id, {
              ok: false,
              error: { code: error.code, message: error.message },
            });
          } else {
            this.ack(ws, frame.id, {
              ok: false,
              error: { code: 'internal', message: 'Could not record the vote' },
            });
          }
        }
        return;
      }
    }
  }
}
