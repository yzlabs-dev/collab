import {
  AppError,
  createIdGenerator,
  NOTE_BODY_MAX_BYTES,
  NOTE_UPDATE_ACTIVITY_THROTTLE_MS,
  type CreateNoteInput,
  type NoteDto,
  type NoteListItemDto,
  type NoteListQuery,
  type NoteListDto,
  type UpdateNoteInput,
} from '@collab/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../db/client';
import { folders, notes, type FolderRow, type NoteRow } from '../db/schema';
import type { Env } from '../env';
import { canDelete, canEdit, canRead } from '../policy';
import { scopedReadSql } from '../policy/sql';
import { emitActivity, flushActivity, type PreparedActivity } from './activity';
import { assertProjectWritable, canReadFolder, hasProjectAccess, locateProject } from './folders';

const ids = createIdGenerator();

type Actor = { id: string; role: 'admin' | 'member' };

function toDto(note: NoteRow): NoteDto {
  return {
    id: note.id,
    projectId: note.projectId,
    folderId: note.folderId,
    visibility: note.visibility,
    title: note.title,
    bodyMd: note.bodyMd,
    createdBy: note.createdBy,
    lastEditedBy: note.lastEditedBy,
    version: note.version,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  };
}

type NoteMetaRow = Pick<
  NoteRow,
  | 'id'
  | 'projectId'
  | 'folderId'
  | 'visibility'
  | 'title'
  | 'createdBy'
  | 'lastEditedBy'
  | 'version'
  | 'createdAt'
  | 'updatedAt'
>;

function toListItem(note: NoteMetaRow): NoteListItemDto {
  return {
    id: note.id,
    projectId: note.projectId,
    folderId: note.folderId,
    visibility: note.visibility,
    title: note.title,
    createdBy: note.createdBy,
    lastEditedBy: note.lastEditedBy,
    version: note.version,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  };
}

/**
 * Normalizes line endings and rejects NUL bytes. Markdown is stored verbatim:
 * sanitization belongs to the render path, not to storage.
 */
export function normalizeNoteBody(body: string): string {
  if (body.includes('\u0000')) {
    throw new AppError('validation_failed', 'Note body cannot contain NUL bytes', {
      field: 'bodyMd',
    });
  }
  const normalized = body.replace(/\r\n?/g, '\n');
  if (new TextEncoder().encode(normalized).length > NOTE_BODY_MAX_BYTES) {
    throw new AppError('payload_too_large', 'Note body exceeds 500 KB');
  }
  return normalized;
}

/**
 * A note may only reference a live note folder in the same scope. Invisible
 * folders stay 404; visible folders of the wrong kind or scope are 422.
 */
async function resolveFolderForNote(
  db: Database,
  actor: Actor,
  projectId: string | null,
  folderId: string | null,
): Promise<FolderRow | null> {
  if (folderId === null) return null;
  const folder = await db
    .select()
    .from(folders)
    .where(and(eq(folders.id, folderId), isNull(folders.deletedAt)))
    .get();
  if (!folder) throw new AppError('not_found');
  const access = folder.projectId ? await hasProjectAccess(db, actor, folder.projectId) : false;
  if (!canReadFolder(actor, folder, access)) throw new AppError('not_found');
  if (folder.kind !== 'note' || folder.projectId !== projectId) {
    throw new AppError('validation_failed', 'Folder must be a note folder in the same scope', {
      field: 'folderId',
    });
  }
  return folder;
}

async function readableNoteRow(db: Database, actor: Actor, id: string): Promise<NoteRow | null> {
  const row = await db
    .select()
    .from(notes)
    .where(and(eq(notes.id, id), isNull(notes.deletedAt)))
    .get();
  if (!row) return null;
  const access = row.projectId ? await hasProjectAccess(db, actor, row.projectId) : false;
  return canRead(
    actor,
    {
      kind: 'note',
      projectId: row.projectId,
      visibility: row.visibility,
      createdBy: row.createdBy,
      deletedAt: row.deletedAt,
    },
    access,
  )
    ? row
    : null;
}

async function loadNote(db: Database, actor: Actor, id: string): Promise<NoteRow> {
  const row = await readableNoteRow(db, actor, id);
  if (!row) throw new AppError('not_found');
  return row;
}

export async function getNote(env: Env, actor: Actor, id: string): Promise<NoteDto> {
  return toDto(await loadNote(createDb(env.DB), actor, id));
}

function encodeCursor(note: { updatedAt: number; id: string }): string {
  return `${note.updatedAt}.${note.id}`;
}

function decodeCursor(cursor: string): { updatedAt: number; id: string } {
  const separator = cursor.indexOf('.');
  const timestamp = cursor.slice(0, separator);
  const id = cursor.slice(separator + 1);
  if (separator < 1 || !/^\d+$/.test(timestamp) || id.length === 0) {
    throw new AppError('validation_failed', 'Invalid cursor', { field: 'cursor' });
  }
  return { updatedAt: Number(timestamp), id };
}

function ftsMatch(query: string): string {
  return query
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => `"${term.replaceAll('"', '""')}"`)
    .join(' ');
}

function listConditions(actor: Actor, query: NoteListQuery) {
  const conditions = [
    scopedReadSql(actor.id, actor.role === 'admin', {
      projectId: sql`notes.project_id`,
      visibility: sql`notes.visibility`,
      createdBy: sql`notes.created_by`,
      deletedAt: sql`notes.deleted_at`,
    }),
  ];
  if (query.scope === 'personal') conditions.push(sql`notes.project_id is null`);
  else conditions.push(sql`notes.project_id = ${query.projectId}`);
  if (query.folderId) conditions.push(sql`notes.folder_id = ${query.folderId}`);
  if (query.root) conditions.push(sql`notes.folder_id is null`);
  if (query.q) {
    conditions.push(
      sql`exists (select 1 from notes_fts where notes_fts.ref_id = notes.id and notes_fts match ${ftsMatch(query.q)})`,
    );
  }
  if (query.cursor) {
    const cursor = decodeCursor(query.cursor);
    conditions.push(
      sql`(notes.updated_at < ${cursor.updatedAt} or (notes.updated_at = ${cursor.updatedAt} and notes.id < ${cursor.id}))`,
    );
  }
  return conditions;
}

export async function listNotes(
  env: Env,
  actor: Actor,
  query: NoteListQuery,
): Promise<NoteListDto> {
  const db = createDb(env.DB);
  if (query.scope === 'personal') {
    if (query.projectId) {
      throw new AppError('validation_failed', 'Personal notes cannot filter by project', {
        field: 'projectId',
      });
    }
  } else {
    if (!query.projectId) {
      throw new AppError('validation_failed', 'projectId is required for project notes', {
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
      id: notes.id,
      projectId: notes.projectId,
      folderId: notes.folderId,
      visibility: notes.visibility,
      title: notes.title,
      createdBy: notes.createdBy,
      lastEditedBy: notes.lastEditedBy,
      version: notes.version,
      createdAt: notes.createdAt,
      updatedAt: notes.updatedAt,
    })
    .from(notes)
    .where(and(...listConditions(actor, query)))
    .orderBy(sql`notes.updated_at desc`, sql`notes.id desc`)
    .limit(query.limit + 1);

  const page = rows.slice(0, query.limit);
  return {
    items: page.map(toListItem),
    nextCursor: rows.length > query.limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}

async function hasRecentNoteUpdateActivity(
  db: Database,
  actorId: string,
  noteId: string,
  now: number,
): Promise<boolean> {
  const row = await db.get<{ id: string }>(
    sql`select id from activity_events
        where type = 'note.updated' and actor_id = ${actorId} and entity_id = ${noteId}
          and created_at > ${now - NOTE_UPDATE_ACTIVITY_THROTTLE_MS}
        limit 1`,
  );
  return Boolean(row);
}

export async function createNote(
  env: Env,
  ctx: unknown,
  actor: Actor,
  input: CreateNoteInput,
): Promise<NoteDto> {
  const db = createDb(env.DB);
  const projectId = input.projectId ?? null;
  if (projectId) assertProjectWritable(await locateProject(db, actor, projectId));

  const folderId = input.folderId ?? null;
  await resolveFolderForNote(db, actor, projectId, folderId);
  const visibility = projectId ? input.visibility : 'private';
  const bodyMd = normalizeNoteBody(input.bodyMd);

  const now = Date.now();
  const row: NoteRow = {
    id: ids.ulid(),
    projectId,
    folderId,
    visibility,
    title: input.title,
    bodyMd,
    createdBy: actor.id,
    lastEditedBy: actor.id,
    version: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };

  const statements: BatchItem<'sqlite'>[] = [db.insert(notes).values(row)];
  let activity: PreparedActivity | null = null;
  if (projectId && visibility === 'public') {
    activity = emitActivity(env, ctx, {
      type: 'note.created',
      actorId: actor.id,
      projectId,
      entityType: 'note',
      entityId: row.id,
      payload: { title: row.title },
    });
    statements.push(activity.insert);
  }
  await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  if (activity) await flushActivity(env, ctx, [activity.id]);
  return toDto(row);
}

export async function updateNote(
  env: Env,
  ctx: unknown,
  actor: Actor,
  id: string,
  input: UpdateNoteInput,
): Promise<NoteDto> {
  if (input.title === undefined && input.bodyMd === undefined && input.folderId === undefined) {
    throw new AppError('validation_failed', 'Provide at least one field besides version');
  }
  const db = createDb(env.DB);
  const row = await loadNote(db, actor, id);
  const access = row.projectId ? await hasProjectAccess(db, actor, row.projectId) : false;
  if (
    !canEdit(
      actor,
      {
        kind: 'note',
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
  if (row.projectId) {
    assertProjectWritable(await locateProject(db, actor, row.projectId));
  }

  const folderId = input.folderId === undefined ? row.folderId : input.folderId;
  if (input.folderId !== undefined) {
    await resolveFolderForNote(db, actor, row.projectId, folderId);
  }
  const bodyMd = input.bodyMd === undefined ? row.bodyMd : normalizeNoteBody(input.bodyMd);
  const title = input.title ?? row.title;

  const now = Date.now();
  const updated = await db
    .update(notes)
    .set({
      title,
      bodyMd,
      folderId,
      lastEditedBy: actor.id,
      version: row.version + 1,
      updatedAt: now,
    })
    .where(and(eq(notes.id, id), eq(notes.version, input.version), isNull(notes.deletedAt)))
    .returning()
    .get();

  if (!updated) {
    const current = await readableNoteRow(db, actor, id);
    if (!current) throw new AppError('not_found');
    throw new AppError('version_conflict', 'The note changed since you loaded it', {
      note: toDto(current),
    });
  }

  if (row.projectId && updated.visibility === 'public') {
    if (!(await hasRecentNoteUpdateActivity(db, actor.id, id, now))) {
      const activity = emitActivity(env, ctx, {
        type: 'note.updated',
        actorId: actor.id,
        projectId: row.projectId,
        entityType: 'note',
        entityId: id,
        payload: { title: updated.title },
      });
      await db.batch([activity.insert]);
      await flushActivity(env, ctx, [activity.id]);
    }
  }
  return toDto(updated);
}

export async function publishNote(
  env: Env,
  ctx: unknown,
  actor: Actor,
  id: string,
): Promise<NoteDto> {
  const db = createDb(env.DB);
  const row = await loadNote(db, actor, id);
  if (row.createdBy !== actor.id) throw new AppError('forbidden');
  if (row.visibility === 'public') return toDto(row);
  if (!row.projectId) {
    throw new AppError('validation_failed', 'Personal notes cannot be published');
  }
  assertProjectWritable(await locateProject(db, actor, row.projectId));

  const now = Date.now();
  const updated = await db
    .update(notes)
    .set({
      visibility: 'public',
      lastEditedBy: actor.id,
      version: row.version + 1,
      updatedAt: now,
    })
    .where(and(eq(notes.id, id), isNull(notes.deletedAt)))
    .returning()
    .get();
  if (!updated) throw new AppError('not_found');

  const activity = emitActivity(env, ctx, {
    type: 'note.created',
    actorId: actor.id,
    projectId: row.projectId,
    entityType: 'note',
    entityId: id,
    payload: { title: updated.title },
  });
  await db.batch([activity.insert]);
  await flushActivity(env, ctx, [activity.id]);
  return toDto(updated);
}

export async function deleteNote(env: Env, actor: Actor, id: string): Promise<void> {
  const db = createDb(env.DB);
  const row = await loadNote(db, actor, id);
  const access = row.projectId ? await hasProjectAccess(db, actor, row.projectId) : false;
  if (
    !canDelete(
      actor,
      {
        kind: 'note',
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
  await db.update(notes).set({ deletedAt: now, updatedAt: now }).where(eq(notes.id, id)).run();
}
