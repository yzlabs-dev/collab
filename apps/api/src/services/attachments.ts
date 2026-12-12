import {
  AppError,
  MESSAGE_MAX_ATTACHMENTS,
  type MessageAttachmentDto,
  type SendMessageInput,
} from '@collab/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Database } from '../db/client';
import {
  documents,
  files,
  messageAttachments,
  type ChannelRow,
  type DocumentRow,
} from '../db/schema';
import { canRead, type Actor } from '../policy';
import { isPreviewSafe } from './files';
import { hasProjectAccess } from './folders';

/** One `message_attachments` row before the message id is known. */
export interface PreparedAttachment {
  fileId: string;
  documentId: string | null;
  position: number;
}

export interface PreparedAttachments {
  rows: PreparedAttachment[];
  dtos: MessageAttachmentDto[];
}

type FileRow = typeof files.$inferSelect;

function toAttachmentDto(
  file: Pick<FileRow, 'id' | 'name' | 'mimeType' | 'sizeBytes'>,
): MessageAttachmentDto {
  return {
    fileId: file.id,
    name: file.name,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    previewable: isPreviewSafe(file.mimeType),
  };
}

function assertUnique(ids: string[], field: 'attachmentFileIds' | 'shareDocumentIds'): void {
  if (new Set(ids).size !== ids.length) {
    throw new AppError('validation_failed', 'Duplicate attachments', { field });
  }
}

async function loadOwnedFiles(
  db: Database,
  actor: Actor,
  ids: string[],
): Promise<Map<string, FileRow>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db.select().from(files).where(inArray(files.id, unique));
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const id of unique) {
    const row = byId.get(id);
    // Another user's upload is indistinguishable from a missing one.
    if (!row || row.deletedAt !== null || row.uploadedBy !== actor.id) {
      throw new AppError('not_found', 'File not found', { field: 'attachmentFileIds' });
    }
  }
  // A document owns its file; sharing it must go through `shareDocumentIds`.
  const inDocument = await db
    .select({ fileId: documents.fileId })
    .from(documents)
    .where(inArray(documents.fileId, unique))
    .limit(1)
    .get();
  if (inDocument) {
    throw new AppError('validation_failed', 'File belongs to a document', {
      field: 'attachmentFileIds',
    });
  }

  const attached = await db
    .select({ fileId: messageAttachments.fileId })
    .from(messageAttachments)
    .where(inArray(messageAttachments.fileId, unique))
    .limit(1)
    .get();
  if (attached) {
    throw new AppError('validation_failed', 'File is already attached', {
      field: 'attachmentFileIds',
    });
  }
  return byId;
}

/**
 * Documents a sender may share: non-deleted rows the sender can read
 * (`AUTH_AND_PERMISSIONS.md` §6.2). Unreadable or missing documents are a 404.
 */
async function loadReadableDocuments(
  db: Database,
  actor: Actor,
  ids: string[],
): Promise<Map<string, DocumentRow>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select()
    .from(documents)
    .where(and(inArray(documents.id, unique), isNull(documents.deletedAt)));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const projectAccess = new Map<string, boolean>();

  for (const id of unique) {
    const row = byId.get(id);
    if (!row) throw new AppError('not_found', 'Document not found', { field: 'shareDocumentIds' });

    let access = false;
    if (row.projectId) {
      let cached = projectAccess.get(row.projectId);
      if (cached === undefined) {
        cached = await hasProjectAccess(db, actor, row.projectId);
        projectAccess.set(row.projectId, cached);
      }
      access = cached;
    }
    const readable = canRead(
      actor,
      {
        kind: 'document',
        projectId: row.projectId,
        visibility: row.visibility,
        createdBy: row.createdBy,
        deletedAt: row.deletedAt,
      },
      access,
    );
    if (!readable) {
      throw new AppError('not_found', 'Document not found', { field: 'shareDocumentIds' });
    }
  }
  return byId;
}

/**
 * Validates the attachment fields of a send (`AUTH_AND_PERMISSIONS.md` §8):
 * sender-owned unattached uploads, plus documents the sender can read that are
 * shared into a DM only. The combined count is capped at
 * `MESSAGE_MAX_ATTACHMENTS`.
 */
export async function prepareMessageAttachments(
  db: Database,
  actor: Actor,
  channel: Pick<ChannelRow, 'kind'>,
  input: Pick<SendMessageInput, 'attachmentFileIds' | 'shareDocumentIds'>,
): Promise<PreparedAttachments> {
  const fileIds = input.attachmentFileIds ?? [];
  const documentIds = input.shareDocumentIds ?? [];
  const total = fileIds.length + documentIds.length;

  if (total > MESSAGE_MAX_ATTACHMENTS) {
    throw new AppError(
      'validation_failed',
      `At most ${MESSAGE_MAX_ATTACHMENTS} attachments are allowed`,
      { field: 'attachmentFileIds' },
    );
  }
  if (fileIds.length === 0 && documentIds.length === 0) {
    return { rows: [], dtos: [] };
  }
  assertUnique(fileIds, 'attachmentFileIds');
  assertUnique(documentIds, 'shareDocumentIds');

  if (documentIds.length > 0 && channel.kind !== 'dm') {
    throw new AppError('validation_failed', 'Documents can only be shared in DMs', {
      field: 'shareDocumentIds',
    });
  }

  const fileRows = await loadOwnedFiles(db, actor, fileIds);
  const documentRows = await loadReadableDocuments(db, actor, documentIds);

  const documentFileIds = [...new Set([...documentRows.values()].map((row) => row.fileId))];
  const documentFiles =
    documentFileIds.length === 0
      ? []
      : await db
          .select()
          .from(files)
          .where(and(inArray(files.id, documentFileIds), isNull(files.deletedAt)));
  const documentFilesById = new Map(documentFiles.map((row) => [row.id, row]));

  const rows: PreparedAttachment[] = [];
  const dtos: MessageAttachmentDto[] = [];

  for (const fileId of fileIds) {
    const file = fileRows.get(fileId);
    if (!file) throw new AppError('not_found', 'File not found', { field: 'attachmentFileIds' });
    rows.push({ fileId, documentId: null, position: rows.length });
    dtos.push(toAttachmentDto(file));
  }

  for (const documentId of documentIds) {
    const document = documentRows.get(documentId);
    if (!document) {
      throw new AppError('not_found', 'Document not found', { field: 'shareDocumentIds' });
    }
    const file = documentFilesById.get(document.fileId);
    if (!file) {
      throw new AppError('not_found', 'Document not found', { field: 'shareDocumentIds' });
    }
    rows.push({ fileId: document.fileId, documentId, position: rows.length });
    dtos.push(toAttachmentDto(file));
  }

  return { rows, dtos };
}

/** Inserts one `message_attachments` row per prepared attachment. */
export function attachmentStatements(
  db: Database,
  messageId: string,
  rows: PreparedAttachment[],
): BatchItem<'sqlite'>[] {
  return rows.map((row) =>
    db.insert(messageAttachments).values({
      messageId,
      fileId: row.fileId,
      documentId: row.documentId,
      position: row.position,
    }),
  );
}

/** Attachment DTOs grouped by message id, ordered by position. */
export async function attachmentsByMessage(
  db: Database,
  messageIds: string[],
): Promise<Map<string, MessageAttachmentDto[]>> {
  const map = new Map<string, MessageAttachmentDto[]>();
  const unique = [...new Set(messageIds)];
  if (unique.length === 0) return map;

  const rows = await db
    .select({
      messageId: messageAttachments.messageId,
      id: files.id,
      name: files.name,
      mimeType: files.mimeType,
      sizeBytes: files.sizeBytes,
    })
    .from(messageAttachments)
    .innerJoin(files, eq(files.id, messageAttachments.fileId))
    .where(and(inArray(messageAttachments.messageId, unique), isNull(files.deletedAt)))
    .orderBy(
      asc(messageAttachments.messageId),
      asc(messageAttachments.position),
      asc(messageAttachments.fileId),
    );

  for (const row of rows) {
    const list = map.get(row.messageId) ?? [];
    list.push(toAttachmentDto(row));
    map.set(row.messageId, list);
  }
  return map;
}

/** Attachment DTOs for one message. */
export async function attachmentsForMessage(
  db: Database,
  messageId: string,
): Promise<MessageAttachmentDto[]> {
  return (await attachmentsByMessage(db, [messageId])).get(messageId) ?? [];
}
