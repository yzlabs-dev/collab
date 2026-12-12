import { z } from 'zod';
import { Ulid } from '../ids';
import { UnixMs, UserSummaryDto } from './common';

export const CommentBody = z.string().trim().min(1).max(4000);

export const CreateCommentInput = z.object({ body: CommentBody });
export type CreateCommentInput = z.infer<typeof CreateCommentInput>;

export const UpdateCommentInput = z.object({ body: CommentBody });
export type UpdateCommentInput = z.infer<typeof UpdateCommentInput>;

export const CommentDto = z.object({
  id: z.string().min(1),
  taskId: z.string().min(1),
  author: UserSummaryDto,
  body: z.string(),
  createdAt: UnixMs,
  editedAt: UnixMs.nullable(),
});
export type CommentDto = z.infer<typeof CommentDto>;

export const CommentListDto = z.object({
  items: z.array(CommentDto),
  nextCursor: z.string().nullable(),
});
export type CommentListDto = z.infer<typeof CommentListDto>;

export const CommentListQuery = z.object({
  cursor: Ulid.optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
export type CommentListQuery = z.infer<typeof CommentListQuery>;
