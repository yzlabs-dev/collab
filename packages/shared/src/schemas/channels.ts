import { z } from 'zod';
import { ChannelKind, ChannelParentType } from '../constants';
import { Ulid } from '../ids';
import { UnixMs } from './common';

/** A channel member together with their display fields. */
export const ChannelMemberSummary = z.object({
  userId: z.string().min(1),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  joinedAt: UnixMs,
  muted: z.boolean(),
});
export type ChannelMemberSummary = z.infer<typeof ChannelMemberSummary>;

/**
 * Channel as returned by the management API. Unread counters are placeholders
 * until T042/T049 compute them from `messages` and read receipts.
 */
export const ChannelDto = z.object({
  id: z.string().min(1),
  kind: ChannelKind,
  projectId: z.string().nullable(),
  name: z.string().nullable(),
  topic: z.string(),
  parentType: ChannelParentType.nullable(),
  parentId: z.string().nullable(),
  createdBy: z.string().min(1),
  createdAt: UnixMs,
  updatedAt: UnixMs,
  lastMessageId: z.string().nullable(),
  archivedAt: UnixMs.nullable(),
  unreadCount: z.number().int().min(0),
  mentionCount: z.number().int().min(0),
  muted: z.boolean(),
  members: z.array(ChannelMemberSummary),
});
export type ChannelDto = z.infer<typeof ChannelDto>;

/** Create a workspace channel, or a project channel inside `projectId`. */
export const CreateChannelInput = z
  .object({
    kind: z.enum(['workspace', 'project']),
    name: z.string().trim().min(1).max(100),
    topic: z.string().trim().max(500).default(''),
    projectId: Ulid.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'project' && value.projectId === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'projectId is required for project channels',
        path: ['projectId'],
      });
    }
    if (value.kind === 'workspace' && value.projectId !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Workspace channels cannot set projectId',
        path: ['projectId'],
      });
    }
  });
export type CreateChannelInput = z.infer<typeof CreateChannelInput>;

export const UpdateChannelInput = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    topic: z.string().trim().max(500).optional(),
    archived: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined || value.topic !== undefined || value.archived !== undefined,
    { message: 'Provide name, topic or archived' },
  );
export type UpdateChannelInput = z.infer<typeof UpdateChannelInput>;

/** Get-or-create a direct message with `userId`. */
export const CreateDmInput = z.object({ userId: Ulid });
export type CreateDmInput = z.infer<typeof CreateDmInput>;

/** Start a side chat from a readable task, milestone or document. */
export const CreateSideChatInput = z.object({
  parentType: ChannelParentType,
  parentId: Ulid,
  name: z.string().trim().min(1).max(200).optional(),
});
export type CreateSideChatInput = z.infer<typeof CreateSideChatInput>;

/** Filters for `GET /channels`. */
export const ChannelListQuery = z.object({
  kind: ChannelKind.optional(),
  projectId: Ulid.optional(),
  includeArchived: z.boolean().default(false),
});
export type ChannelListQuery = z.infer<typeof ChannelListQuery>;
