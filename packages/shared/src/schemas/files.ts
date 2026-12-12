import { z } from 'zod';
import { Visibility } from '../constants';
import { Ulid } from '../ids';
import { UnixMs } from './common';

/** A stored file. `name` is the sanitized original filename. */
export const FileDto = z.object({
  id: z.string().min(1),
  name: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
});
export type FileDto = z.infer<typeof FileDto>;

/** Fields accepted alongside the `file` part on `POST /documents`. */
export const DocumentUploadFields = z.object({
  projectId: Ulid.optional(),
  folderId: Ulid.optional(),
  visibility: Visibility.optional(),
  name: z.string().trim().min(1).max(200).optional(),
});
export type DocumentUploadFields = z.infer<typeof DocumentUploadFields>;

export const UpdateDocumentInput = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    folderId: Ulid.nullable().optional(),
  })
  .refine((value) => value.name !== undefined || value.folderId !== undefined, {
    message: 'Provide name or folderId',
  });
export type UpdateDocumentInput = z.infer<typeof UpdateDocumentInput>;

/** Document metadata plus the stored file's server-detected details. */
export const DocumentDto = z.object({
  id: z.string().min(1),
  fileId: z.string().min(1),
  projectId: z.string().nullable(),
  folderId: z.string().nullable(),
  visibility: Visibility,
  name: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  createdBy: z.string().min(1),
  createdAt: UnixMs,
  updatedAt: UnixMs,
});
export type DocumentDto = z.infer<typeof DocumentDto>;

export const DocumentListQuery = z.object({
  scope: z.enum(['personal', 'project']),
  projectId: Ulid.optional(),
  folderId: Ulid.optional(),
  root: z.boolean().optional(),
  q: z.string().trim().min(1).max(200).optional(),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
export type DocumentListQuery = z.infer<typeof DocumentListQuery>;

export const DocumentListDto = z.object({
  items: z.array(DocumentDto),
  nextCursor: z.string().nullable(),
});
export type DocumentListDto = z.infer<typeof DocumentListDto>;
