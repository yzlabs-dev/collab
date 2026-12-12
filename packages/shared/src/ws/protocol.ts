import { z } from 'zod';
import { MESSAGE_MAX_CHARS } from '../constants';
import { ErrorCode } from '../errors';
import { Ulid } from '../ids';
import { ChannelDto } from '../schemas/channels';
import { UnixMs } from '../schemas/common';

/**
 * WebSocket protocol for `docs/REALTIME_CHAT.md` §4. Both sides validate every
 * inbound frame; the frame limit and close codes are shared so the client and
 * the `UserDO`/`ChannelDO` cannot drift.
 */
export const WS_MAX_FRAME_BYTES = 64 * 1024;

/** Close codes from `docs/REALTIME_CHAT.md` §4. */
export const WS_CLOSE_CODES = {
  normal: 1000,
  goingAway: 1001,
  sessionRevoked: 4001,
  protocolViolation: 4002,
  originRejected: 4003,
} as const;
export type WsCloseCode = (typeof WS_CLOSE_CODES)[keyof typeof WS_CLOSE_CODES];

/** User presence as computed by `UserDO`. */
export const PresenceState = z.enum(['active', 'idle', 'offline']);
export type PresenceState = z.infer<typeof PresenceState>;

/**
 * DTOs owned by later chat tasks (T042, T046, T060). They are declared here so
 * the protocol can include every frame now; when the feature DTOs land they
 * replace these structural definitions without changing frame shapes.
 */
export const WsMessageDto = z.object({
  id: Ulid,
  channelId: Ulid,
  authorId: z.string().min(1).nullable(),
  kind: z.enum(['user', 'system', 'poll']),
  body: z.string(),
  clientMsgId: z.string().min(1).nullable(),
  createdAt: UnixMs,
  editedAt: UnixMs.nullable(),
  deleted: z.boolean(),
});
export type WsMessageDto = z.infer<typeof WsMessageDto>;

export const WsReactionSummary = z.object({
  emoji: z.string().min(1),
  userIds: z.array(z.string().min(1)),
});
export type WsReactionSummary = z.infer<typeof WsReactionSummary>;

export const WsPollOption = z.object({
  id: Ulid,
  label: z.string(),
  position: z.number().int().min(0),
  votes: z.array(z.string().min(1)),
});
export type WsPollOption = z.infer<typeof WsPollOption>;

export const WsPollDto = z.object({
  id: Ulid,
  messageId: Ulid,
  question: z.string(),
  multiChoice: z.boolean(),
  closesAt: UnixMs.nullable(),
  closedAt: UnixMs.nullable(),
  createdBy: z.string().min(1),
  options: z.array(WsPollOption),
});
export type WsPollDto = z.infer<typeof WsPollDto>;

export const WsNotificationDto = z.object({
  id: Ulid,
  type: z.string().min(1),
  critical: z.boolean(),
  projectId: z.string().min(1).nullable(),
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  actorId: z.string().min(1).nullable(),
  title: z.string(),
  body: z.string(),
  url: z.string(),
  createdAt: UnixMs,
  readAt: UnixMs.nullable(),
  acknowledgedAt: UnixMs.nullable(),
});
export type WsNotificationDto = z.infer<typeof WsNotificationDto>;

/** Protocol-level error payload. `not_implemented` marks T042+ stubs. */
export const WsErrorCode = z.union([ErrorCode, z.literal('not_implemented')]);
export type WsErrorCode = z.infer<typeof WsErrorCode>;

export const WsError = z.object({
  code: WsErrorCode,
  message: z.string(),
});
export type WsError = z.infer<typeof WsError>;

const RequestId = z.string().min(1).max(64);
const PresenceSnapshotEntry = z.object({
  userId: z.string().min(1),
  state: PresenceState,
});

/** Client → server frames (`docs/REALTIME_CHAT.md` §4). */
export const ClientToServerFrame = z.discriminatedUnion('t', [
  z.object({ t: z.literal('ping') }),
  z.object({
    t: z.literal('presence.set'),
    state: z.enum(['active', 'idle']),
  }),
  z.object({
    t: z.literal('message.send'),
    id: RequestId,
    channelId: Ulid,
    clientMsgId: z.string().min(1).max(64),
    body: z.string().max(MESSAGE_MAX_CHARS),
    attachmentFileIds: z.array(Ulid).max(10).optional(),
    shareDocumentIds: z.array(Ulid).max(10).optional(),
  }),
  z.object({
    t: z.literal('message.edit'),
    id: RequestId,
    messageId: Ulid,
    body: z.string().max(MESSAGE_MAX_CHARS),
  }),
  z.object({
    t: z.literal('message.delete'),
    id: RequestId,
    messageId: Ulid,
  }),
  z.object({
    t: z.literal('reaction.set'),
    id: RequestId,
    messageId: Ulid,
    emoji: z.string().min(1).max(64),
    on: z.boolean(),
  }),
  z.object({
    t: z.literal('typing'),
    channelId: Ulid,
    state: z.enum(['start', 'stop']),
  }),
  z.object({
    t: z.literal('read'),
    channelId: Ulid,
    messageId: Ulid,
  }),
  z.object({
    t: z.literal('command.run'),
    id: RequestId,
    channelId: Ulid,
    name: z.string().min(1).max(32),
    rawArgs: z.string().max(2000),
    clientMsgId: z.string().min(1).max(64),
  }),
  z.object({
    t: z.literal('poll.vote'),
    id: RequestId,
    pollId: Ulid,
    optionIds: z.array(Ulid).min(1).max(10),
  }),
]);
export type ClientToServerFrame = z.infer<typeof ClientToServerFrame>;

export type ClientToServerFrameType = ClientToServerFrame['t'];

/**
 * A request/response acknowledgement. Successful acks may carry `data`;
 * failed acks always carry `error`.
 */
export const AckFrame = z
  .object({
    t: z.literal('ack'),
    id: RequestId,
    ok: z.boolean(),
    data: z.unknown().optional(),
    error: WsError.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.ok && value.error !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'A successful ack cannot carry an error',
        path: ['error'],
      });
    }
    if (!value.ok && value.error === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'A failed ack must carry an error',
        path: ['error'],
      });
    }
  });
export type AckFrame = z.infer<typeof AckFrame>;

/** Server → client frames (`docs/REALTIME_CHAT.md` §4). */
export const ServerToClientFrame = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('ready'),
    userId: z.string().min(1),
    serverTime: UnixMs,
    presence: z.array(PresenceSnapshotEntry),
  }),
  z.object({ t: z.literal('pong') }),
  AckFrame,
  z.object({ t: z.literal('message.created'), message: WsMessageDto }),
  z.object({ t: z.literal('message.updated'), message: WsMessageDto }),
  z.object({
    t: z.literal('reaction.updated'),
    channelId: Ulid,
    messageId: Ulid,
    reactions: z.array(WsReactionSummary),
  }),
  z.object({
    t: z.literal('poll.updated'),
    channelId: Ulid,
    messageId: Ulid,
    poll: WsPollDto,
  }),
  z.object({
    t: z.literal('typing'),
    channelId: Ulid,
    userId: z.string().min(1),
    state: z.enum(['start', 'stop']),
  }),
  z.object({
    t: z.literal('presence.updated'),
    userId: z.string().min(1),
    state: PresenceState,
  }),
  z.object({
    t: z.literal('read.updated'),
    channelId: Ulid,
    userId: z.string().min(1),
    messageId: Ulid,
  }),
  z.object({
    t: z.literal('unread.updated'),
    channelId: Ulid,
    unreadCount: z.number().int().min(0),
    mentionCount: z.number().int().min(0),
  }),
  z.object({
    t: z.literal('channel.created'),
    channel: ChannelDto,
  }),
  z.object({
    t: z.literal('channel.updated'),
    channel: ChannelDto,
  }),
  z.object({ t: z.literal('channel.removed'), channelId: Ulid }),
  z.object({
    t: z.literal('command.result'),
    id: RequestId,
    kind: z.literal('ephemeral'),
    text: z.string(),
  }),
  z.object({
    t: z.literal('notification.created'),
    notification: WsNotificationDto,
  }),
  z.object({
    t: z.literal('notification.updated'),
    notificationId: Ulid,
    readAt: UnixMs.nullable().optional(),
    acknowledgedAt: UnixMs.nullable().optional(),
  }),
  z.object({ t: z.literal('session.revoked') }),
  z.object({
    t: z.literal('error'),
    code: WsErrorCode,
    message: z.string(),
  }),
]);
export type ServerToClientFrame = z.infer<typeof ServerToClientFrame>;

export type ServerToClientFrameType = ServerToClientFrame['t'];
