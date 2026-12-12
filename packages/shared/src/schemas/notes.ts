import { z } from 'zod';
import { FolderKind, Visibility } from '../constants';
import { Ulid } from '../ids';
import { UnixMs } from './common';

/** A folder in a kind and scope. Scope is personal when `projectId` is null. */
export const FolderDto = z.object({
  id: z.string().min(1),
  kind: FolderKind,
  projectId: z.string().nullable(),
  parentId: z.string().nullable(),
  name: z.string(),
});
export type FolderDto = z.infer<typeof FolderDto>;

export const CreateFolderInput = z.object({
  kind: FolderKind,
  projectId: Ulid.optional(),
  parentId: Ulid.nullable().optional(),
  name: z.string().trim().min(1).max(200),
});
export type CreateFolderInput = z.infer<typeof CreateFolderInput>;

export const UpdateFolderInput = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    parentId: Ulid.nullable().optional(),
  })
  .refine((value) => value.name !== undefined || value.parentId !== undefined, {
    message: 'Provide name or parentId',
  });
export type UpdateFolderInput = z.infer<typeof UpdateFolderInput>;

export const CreateNoteInput = z.object({
  projectId: Ulid.optional(),
  folderId: Ulid.nullable().optional(),
  title: z.string().trim().min(1).max(200),
  bodyMd: z.string().default(''),
  visibility: Visibility.default('public'),
});
export type CreateNoteInput = z.infer<typeof CreateNoteInput>;

export const UpdateNoteInput = z
  .object({
    version: z.number().int().positive(),
    title: z.string().trim().min(1).max(200).optional(),
    bodyMd: z.string().optional(),
    folderId: Ulid.nullable().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined || value.bodyMd !== undefined || value.folderId !== undefined,
    { message: 'Provide at least one field besides version' },
  );
export type UpdateNoteInput = z.infer<typeof UpdateNoteInput>;

/** Full note, including the Markdown body. */
export const NoteDto = z.object({
  id: z.string().min(1),
  projectId: z.string().nullable(),
  folderId: z.string().nullable(),
  visibility: Visibility,
  title: z.string(),
  bodyMd: z.string(),
  createdBy: z.string().min(1),
  lastEditedBy: z.string().min(1),
  version: z.number().int().positive(),
  createdAt: UnixMs,
  updatedAt: UnixMs,
});
export type NoteDto = z.infer<typeof NoteDto>;

/** Note list row: metadata only, never the body. */
export const NoteListItemDto = z.object({
  id: z.string().min(1),
  projectId: z.string().nullable(),
  folderId: z.string().nullable(),
  visibility: Visibility,
  title: z.string(),
  createdBy: z.string().min(1),
  lastEditedBy: z.string().min(1),
  version: z.number().int().positive(),
  createdAt: UnixMs,
  updatedAt: UnixMs,
});
export type NoteListItemDto = z.infer<typeof NoteListItemDto>;

export const NoteListQuery = z.object({
  scope: z.enum(['personal', 'project']),
  projectId: Ulid.optional(),
  folderId: Ulid.optional(),
  root: z.boolean().optional(),
  q: z.string().trim().min(1).max(200).optional(),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
export type NoteListQuery = z.infer<typeof NoteListQuery>;

export const NoteListDto = z.object({
  items: z.array(NoteListItemDto),
  nextCursor: z.string().nullable(),
});
export type NoteListDto = z.infer<typeof NoteListDto>;
