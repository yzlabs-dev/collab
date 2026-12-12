import {
  AppError,
  createIdGenerator,
  DocumentUploadFields,
  type DocumentDto,
  type DocumentListDto,
  type DocumentListQuery,
  type UpdateDocumentInput,
} from '@collab/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../db/client';
import { documents, files, type DocumentRow, type FileRow } from '../db/schema';
import type { Env } from '../env';
import { canDelete, canEdit, canRead } from '../policy';
import { scopedReadSql } from '../policy/sql';
import { emitActivity, flushActivity, type PreparedActivity } from './activity';
import {
  assertProjectWritable,
  assertFolderInScope,
  hasProjectAccess,
  locateProject,
} from './folders';
import { deleteR2Object, sanitizeFilename, streamFileResponse, type StoredUpload } from './files';
import { archiveSideChatsForParent } from './sideChats';

const ids = createIdGenerator();

type Actor = { id: string; role: 'admin' | 'member' };

function toDto(document: DocumentRow, file: FileRow): DocumentDto {
  return {
    id: document.id,
    fileId: document.fileId,
    projectId: document.projectId,
    folderId: document.folderId,
    visibility: document.visibility,
    name: document.name,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    createdBy: document.createdBy,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

async function loadFileForDocument(db: Database, fileId: string): Promise<FileRow> {
  const file = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), isNull(files.deletedAt)))
    .get();
  if (!file) throw new AppError('not_found');
  return file;
}

async function loadDocumentRow(db: Database, actor: Actor, id: string): Promise<DocumentRow> {
  const row = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
    .get();
  if (!row) throw new AppError('not_found');
  const access = row.projectId ? await hasProjectAccess(db, actor, row.projectId) : false;
  if (
    !canRead(
      actor,
      {
        kind: 'document',
        projectId: row.projectId,
        visibility: row.visibility,
        createdBy: row.createdBy,
        deletedAt: row.deletedAt,
      },
      access,
    )
  ) {
    throw new AppError('not_found');
  }
  return row;
}

function encodeCursor(document: { createdAt: number; id: string }): string {
  return `${document.createdAt}.${document.id}`;
}

function decodeCursor(cursor: string): { createdAt: number; id: string } {
  const separator = cursor.indexOf('.');
  const timestamp = cursor.slice(0, separator);
  const id = cursor.slice(separator + 1);
  if (separator < 1 || !/^\d+$/.test(timestamp) || id.length === 0) {
    throw new AppError('validation_failed', 'Invalid cursor', { field: 'cursor' });
  }
  return { createdAt: Number(timestamp), id };
}

function ftsMatch(query: string): string {
  return query
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => `"${term.replaceAll('"', '""')}"`)
    .join(' ');
}

function listConditions(actor: Actor, query: DocumentListQuery) {
  const conditions = [
    scopedReadSql(actor.id, actor.role === 'admin', {
      projectId: sql`documents.project_id`,
      visibility: sql`documents.visibility`,
      createdBy: sql`documents.created_by`,
      deletedAt: sql`documents.deleted_at`,
    }),
    sql`files.deleted_at is null`,
  ];
  if (query.scope === 'personal') conditions.push(sql`documents.project_id is null`);
  else conditions.push(sql`documents.project_id = ${query.projectId}`);
  if (query.folderId) conditions.push(sql`documents.folder_id = ${query.folderId}`);
  if (query.root) conditions.push(sql`documents.folder_id is null`);
  if (query.q) {
    conditions.push(
      sql`exists (select 1 from documents_fts where documents_fts.ref_id = documents.id and documents_fts match ${ftsMatch(query.q)})`,
    );
  }
  if (query.cursor) {
    const cursor = decodeCursor(query.cursor);
    conditions.push(
      sql`(documents.created_at < ${cursor.createdAt} or (documents.created_at = ${cursor.createdAt} and documents.id < ${cursor.id}))`,
    );
  }
  return conditions;
}

export async function listDocuments(
  env: Env,
  actor: Actor,
  query: DocumentListQuery,
): Promise<DocumentListDto> {
  const db = createDb(env.DB);
  if (query.scope === 'personal') {
    if (query.projectId) {
      throw new AppError('validation_failed', 'Personal documents cannot filter by project', {
        field: 'projectId',
      });
    }
  } else {
    if (!query.projectId) {
      throw new AppError('validation_failed', 'projectId is required for project documents', {
        field: 'projectId',
      });
    }
    await locateProject(db, actor, query.projectId);
  }
  if (query.folderId && query.root) {
    throw new AppError('validation_failed', 'Use folderId or root, not both', {
      field: 'folderId',
    });
  }

  const rows = await db
    .select({
      id: documents.id,
      fileId: documents.fileId,
      projectId: documents.projectId,
      folderId: documents.folderId,
      visibility: documents.visibility,
      name: documents.name,
      createdBy: documents.createdBy,
      createdAt: documents.createdAt,
      updatedAt: documents.updatedAt,
      mimeType: files.mimeType,
      sizeBytes: files.sizeBytes,
    })
    .from(documents)
    .innerJoin(files, eq(files.id, documents.fileId))
    .where(and(...listConditions(actor, query)))
    .orderBy(sql`documents.created_at desc`, sql`documents.id desc`)
    .limit(query.limit + 1);

  const page = rows.slice(0, query.limit);
  return {
    items: page.map((row) => ({
      id: row.id,
      fileId: row.fileId,
      projectId: row.projectId,
      folderId: row.folderId,
      visibility: row.visibility,
      name: row.name,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    nextCursor: rows.length > query.limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}

export async function getDocument(env: Env, actor: Actor, id: string): Promise<DocumentDto> {
  const db = createDb(env.DB);
  const row = await loadDocumentRow(db, actor, id);
  return toDto(row, await loadFileForDocument(db, row.fileId));
}

/**
 * Persists an uploaded file as a document. Personal documents are always
 * private; a folder must be a live document folder in the same scope. On any
 * validation or insert failure the R2 object is removed.
 */
export async function createDocument(
  env: Env,
  ctx: unknown,
  actor: Actor,
  upload: StoredUpload,
): Promise<DocumentDto> {
  const db = createDb(env.DB);
  let activity: PreparedActivity | null = null;
  let documentRow: DocumentRow;
  let fileRow: FileRow;

  try {
    const fields = DocumentUploadFields.parse(Object.fromEntries(upload.fields));
    const projectId = fields.projectId ?? null;
    if (projectId) assertProjectWritable(await locateProject(db, actor, projectId));

    const folderId = fields.folderId ?? null;
    if (folderId) {
      await assertFolderInScope(db, 'document', projectId, folderId, actor);
    }

    const visibility = projectId ? (fields.visibility ?? 'public') : 'private';
    const now = Date.now();
    fileRow = {
      id: upload.id,
      r2Key: upload.r2Key,
      name: upload.name,
      mimeType: upload.mimeType,
      sizeBytes: upload.sizeBytes,
      uploadedBy: actor.id,
      createdAt: now,
      deletedAt: null,
    };
    documentRow = {
      id: ids.ulid(),
      fileId: upload.id,
      projectId,
      folderId,
      visibility,
      name: fields.name === undefined ? upload.name : sanitizeFilename(fields.name),
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    if (projectId && visibility === 'public') {
      activity = emitActivity(env, ctx, {
        type: 'document.uploaded',
        actorId: actor.id,
        projectId,
        entityType: 'document',
        entityId: documentRow.id,
        payload: { name: documentRow.name },
      });
    }
  } catch (error) {
    await deleteR2Object(env.FILES, upload.r2Key);
    throw error;
  }

  const statements: BatchItem<'sqlite'>[] = [
    db.insert(files).values(fileRow),
    db.insert(documents).values(documentRow),
  ];
  if (activity) statements.push(activity.insert);

  try {
    await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  } catch (error) {
    await deleteR2Object(env.FILES, upload.r2Key);
    throw error;
  }
  if (activity) await flushActivity(env, ctx, [activity.id]);
  return toDto(documentRow, fileRow);
}

export async function updateDocument(
  env: Env,
  actor: Actor,
  id: string,
  input: UpdateDocumentInput,
): Promise<DocumentDto> {
  const db = createDb(env.DB);
  const row = await loadDocumentRow(db, actor, id);
  const access = row.projectId ? await hasProjectAccess(db, actor, row.projectId) : false;
  if (
    !canEdit(
      actor,
      {
        kind: 'document',
        projectId: row.projectId,
        visibility: row.visibility,
        createdBy: row.createdBy,
        deletedAt: row.deletedAt,
      },
      access,
    )
  ) {
    throw new AppError('forbidden');
  }
  if (row.projectId) assertProjectWritable(await locateProject(db, actor, row.projectId));

  const folderId = input.folderId === undefined ? row.folderId : input.folderId;
  if (input.folderId !== undefined && folderId !== null) {
    await assertFolderInScope(db, 'document', row.projectId, folderId, actor);
  }
  const name = input.name === undefined ? row.name : sanitizeFilename(input.name);

  const updated = await db
    .update(documents)
    .set({ name, folderId, updatedAt: Date.now() })
    .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
    .returning()
    .get();
  if (!updated) throw new AppError('not_found');
  return toDto(updated, await loadFileForDocument(db, updated.fileId));
}

export async function publishDocument(
  env: Env,
  ctx: unknown,
  actor: Actor,
  id: string,
): Promise<DocumentDto> {
  const db = createDb(env.DB);
  const row = await loadDocumentRow(db, actor, id);
  if (row.createdBy !== actor.id) throw new AppError('forbidden');
  if (row.visibility === 'public') {
    return toDto(row, await loadFileForDocument(db, row.fileId));
  }
  if (!row.projectId) {
    throw new AppError('validation_failed', 'Personal documents cannot be published');
  }
  assertProjectWritable(await locateProject(db, actor, row.projectId));

  const now = Date.now();
  const updated = await db
    .update(documents)
    .set({ visibility: 'public', updatedAt: now })
    .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
    .returning()
    .get();
  if (!updated) throw new AppError('not_found');

  const activity = emitActivity(env, ctx, {
    type: 'document.uploaded',
    actorId: actor.id,
    projectId: row.projectId,
    entityType: 'document',
    entityId: id,
    payload: { name: updated.name },
  });
  await db.batch([activity.insert]);
  await flushActivity(env, ctx, [activity.id]);
  return toDto(updated, await loadFileForDocument(db, updated.fileId));
}

export async function deleteDocument(env: Env, actor: Actor, id: string): Promise<void> {
  const db = createDb(env.DB);
  const row = await loadDocumentRow(db, actor, id);
  const access = row.projectId ? await hasProjectAccess(db, actor, row.projectId) : false;
  if (
    !canDelete(
      actor,
      {
        kind: 'document',
        projectId: row.projectId,
        visibility: row.visibility,
        createdBy: row.createdBy,
        deletedAt: row.deletedAt,
      },
      access,
    )
  ) {
    throw new AppError('forbidden');
  }
  if (row.projectId) assertProjectWritable(await locateProject(db, actor, row.projectId));

  const now = Date.now();
  await db
    .update(documents)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(documents.id, id))
    .run();
  await archiveSideChatsForParent(env, 'document', id, now);
}

/** Authorized download/preview for `/documents/:id/*`. */
export async function serveDocument(
  env: Env,
  actor: Actor,
  id: string,
  preview: boolean,
): Promise<Response> {
  const db = createDb(env.DB);
  const row = await loadDocumentRow(db, actor, id);
  const file = await loadFileForDocument(db, row.fileId);
  return streamFileResponse(env, file, preview);
}
