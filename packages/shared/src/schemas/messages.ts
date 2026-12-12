import { z } from 'zod';
import { MESSAGE_MAX_ATTACHMENTS, MESSAGE_MAX_CHARS } from '../constants';
import { Ulid } from '../ids';
import { UnixMs } from './common';
import { PollDto } from './polls';

/** Message author kind from `docs/DATA_MODEL.md` §5. */
export const MessageKind = z.enum(['user', 'system', 'poll']);
export type MessageKind = z.infer<typeof MessageKind>;

/** Full reaction set for one message, grouped by emoji. */
export const MessageReactionSummary = z.object({
  emoji: z.string().min(1).max(64),
  userIds: z.array(z.string().min(1)),
});
export type MessageReactionSummary = z.infer<typeof MessageReactionSummary>;

/** A file or shared document attached to a message. */
export const MessageAttachmentDto = z.object({
  fileId: z.string().min(1),
  name: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  previewable: z.boolean(),
});
export type MessageAttachmentDto = z.infer<typeof MessageAttachmentDto>;

/** A persisted message. Deleted messages keep their place with an empty body. */
export const MessageDto = z.object({
  id: Ulid,
  channelId: Ulid,
  authorId: z.string().min(1).nullable(),
  kind: MessageKind,
  body: z.string(),
  clientMsgId: z.string().min(1).nullable(),
  createdAt: UnixMs,
  editedAt: UnixMs.nullable(),
  deleted: z.boolean(),
  reactions: z.array(MessageReactionSummary),
  attachments: z.array(MessageAttachmentDto),
  /** Present when `kind = 'poll'`; viewer-scoped `myVotes` on REST reads. */
  poll: PollDto.nullable().optional(),
});
export type MessageDto = z.infer<typeof MessageDto>;

/** One history page, always ascending by message id. */
export const MessagePage = z.object({
  items: z.array(MessageDto),
  hasMoreBefore: z.boolean(),
  hasMoreAfter: z.boolean(),
});
export type MessagePage = z.infer<typeof MessagePage>;

/** Full reaction state broadcast after a reaction change. */
export const MessageReactionState = z.object({
  channelId: Ulid,
  messageId: Ulid,
  reactions: z.array(MessageReactionSummary),
});
export type MessageReactionState = z.infer<typeof MessageReactionState>;

/** Validation fields shared by send and edit. */
const MessageBody = z.string().trim().max(MESSAGE_MAX_CHARS);

/**
 * `POST /channels/:id/messages` and the `message.send` frame. The service
 * trims and rejects an empty body unless attachments are supplied.
 */
export const SendMessageInput = z
  .object({
    clientMsgId: z.string().min(1).max(64),
    body: MessageBody,
    attachmentFileIds: z.array(Ulid).max(MESSAGE_MAX_ATTACHMENTS).optional(),
    shareDocumentIds: z.array(Ulid).max(MESSAGE_MAX_ATTACHMENTS).optional(),
  })
  .superRefine((value, ctx) => {
    const attachments =
      (value.attachmentFileIds?.length ?? 0) + (value.shareDocumentIds?.length ?? 0);
    if (value.body.length === 0 && attachments === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Message body cannot be empty',
        path: ['body'],
      });
    }
  });
export type SendMessageInput = z.infer<typeof SendMessageInput>;

/** `PATCH /messages/:id` and the `message.edit` frame. */
export const EditMessageInput = z.object({
  body: MessageBody,
});
export type EditMessageInput = z.infer<typeof EditMessageInput>;

/**
 * Query for `GET /channels/:id/messages`. At most one anchor is accepted;
 * `limit` defaults to 50 and is capped at 100.
 */
export const MessageHistoryQuery = z
  .object({
    before: Ulid.optional(),
    after: Ulid.optional(),
    around: Ulid.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine(
    (value) =>
      [value.before, value.after, value.around].filter((anchor) => anchor !== undefined).length <=
      1,
    { message: 'Use only one of before, after or around', path: ['before'] },
  );
export type MessageHistoryQuery = z.infer<typeof MessageHistoryQuery>;

/** Emoji used in the reaction route path. */
export const ReactionEmoji = z.string().trim().min(1).max(64);
export type ReactionEmoji = z.infer<typeof ReactionEmoji>;
