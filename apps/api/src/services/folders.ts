import {
  AppError,
  createIdGenerator,
  type CreateFolderInput,
  type FolderDto,
  type FolderKind,
  type UpdateFolderInput,
} from '@collab/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import { folders, projects, type FolderRow } from '../db/schema';
import type { Env } from '../env';
import { isAdmin } from '../policy';

const ids = createIdGenerator();

export type FolderActor = { id: string; role: 'admin' | 'member' };

type ProjectRow = typeof projects.$inferSelect;

/** Admin or assigned member. Mirrors the canonical project access predicate. */
export async function hasProjectAccess(
  db: Database,
  actor: FolderActor,
  projectId: string,
): Promise<boolean> {
  if (isAdmin(actor)) return true;
  const row = await db.get<{ user_id: string }>(
    sql`select user_id from project_members where project_id = ${projectId} and user_id = ${actor.id}`,
  );
  return Boolean(row);
}

/** Loads a project the actor may access; anything else is `404 not_found`. */
export async function locateProject(
  db: Database,
  actor: FolderActor,
  projectId: string,
): Promise<ProjectRow> {
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project || !(await hasProjectAccess(db, actor, projectId))) {
    throw new AppError('not_found');
  }
  return project;
}

/** Archived projects are read-only (`409 project_archived`). */
export function assertProjectWritable(project: ProjectRow | null): void {
  if (project && (project.status === 'archived' || project.archivedAt !== null)) {
    throw new AppError('project_archived');
  }
}

/** DATA_MODEL §9 folder predicate: personal owner, or project access. */
export function canReadFolder(
  actor: FolderActor,
  folder: Pick<FolderRow, 'projectId' | 'createdBy' | 'deletedAt'>,
  hasAccess: boolean,
): boolean {
  if (folder.deletedAt !== null) return false;
  if (folder.projectId === null) return folder.createdBy === actor.id;
  return hasAccess;
}

function toDto(folder: FolderRow): FolderDto {
  return {
    id: folder.id,
    kind: folder.kind,
    projectId: folder.projectId,
    parentId: folder.parentId,
    name: folder.name,
  };
}

/**
 * Asserts that `folderId` is a live folder of `kind` in the given scope that
 * the actor can read. Shared with T032 (document folders).
 */
export async function assertFolderInScope(
  db: Database,
  kind: FolderKind,
  projectId: string | null,
  folderId: string,
  actor: FolderActor,
): Promise<FolderRow> {
  const folder = await db
    .select()
    .from(folders)
    .where(and(eq(folders.id, folderId), isNull(folders.deletedAt)))
    .get();
  const access = folder?.projectId ? await hasProjectAccess(db, actor, folder.projectId) : false;
  if (
    !folder ||
    folder.kind !== kind ||
    folder.projectId !== projectId ||
    !canReadFolder(actor, folder, access)
  ) {
    throw new AppError('not_found');
  }
  return folder;
}

async function assertNameFree(
  db: Database,
  input: {
    kind: FolderKind;
    projectId: string | null;
    parentId: string | null;
    name: string;
    actorId: string;
  },
  excludeId?: string,
): Promise<void> {
  const exclude = excludeId ? sql`and id <> ${excludeId}` : sql``;
  const clash = await db.get<{ id: string }>(
    sql`select id from folders
        where kind = ${input.kind}
          and deleted_at is null
          and lower(name) = lower(${input.name})
          and coalesce(project_id, '') = coalesce(${input.projectId}, '')
          and coalesce(parent_id, '') = coalesce(${input.parentId}, '')
          and (project_id is not null or created_by = ${input.actorId})
          ${exclude}
        limit 1`,
  );
  if (clash) throw new AppError('name_taken');
}

/** Parent must match the child's kind and scope and be readable by the actor. */
async function resolveParent(
  db: Database,
  actor: FolderActor,
  kind: FolderKind,
  projectId: string | null,
  parentId: string,
): Promise<FolderRow> {
  const parent = await db
    .select()
    .from(folders)
    .where(and(eq(folders.id, parentId), isNull(folders.deletedAt)))
    .get();
  if (!parent) throw new AppError('not_found');
  const access = parent.projectId ? await hasProjectAccess(db, actor, parent.projectId) : false;
  if (!canReadFolder(actor, parent, access)) throw new AppError('not_found');
  if (parent.kind !== kind) {
    throw new AppError('validation_failed', 'Parent folder must have the same kind', {
      field: 'parentId',
    });
  }
  if (parent.projectId !== projectId) {
    throw new AppError('validation_failed', 'Parent folder must be in the same scope', {
      field: 'parentId',
    });
  }
  return parent;
}

/** Walks the parent chain; rejects moving a folder into itself or a descendant. */
async function assertNoCycle(db: Database, movingId: string, parent: FolderRow): Promise<void> {
  const seen = new Set<string>();
  let current: FolderRow | null = parent;
  while (current) {
    if (current.id === movingId) {
      throw new AppError('validation_failed', 'Cannot move a folder into its own descendant', {
        field: 'parentId',
      });
    }
    if (seen.has(current.id)) break;
    seen.add(current.id);
    const parentId: string | null = current.parentId;
    current = parentId
      ? ((await db.select().from(folders).where(eq(folders.id, parentId)).get()) ?? null)
      : null;
  }
}

export async function listFolders(
  env: Env,
  actor: FolderActor,
  query: { kind: FolderKind; projectId?: string | null },
): Promise<FolderDto[]> {
  const db = createDb(env.DB);
  const projectId = query.projectId ?? null;
  if (projectId) await locateProject(db, actor, projectId);

  const conditions = [
    eq(folders.kind, query.kind),
    isNull(folders.deletedAt),
    projectId ? eq(folders.projectId, projectId) : isNull(folders.projectId),
  ];
  // Personal folders are owner-only; project folders are visible to project access.
  if (!projectId) conditions.push(eq(folders.createdBy, actor.id));

  const rows = await db
    .select()
    .from(folders)
    .where(and(...conditions))
    .orderBy(sql`${folders.parentId} asc`, sql`lower(${folders.name}) asc`, sql`${folders.id} asc`);
  return rows.map(toDto);
}

export async function createFolder(
  env: Env,
  actor: FolderActor,
  input: CreateFolderInput,
): Promise<FolderDto> {
  const db = createDb(env.DB);
  const projectId = input.projectId ?? null;
  if (projectId) assertProjectWritable(await locateProject(db, actor, projectId));

  const parentId = input.parentId ?? null;
  if (parentId) await resolveParent(db, actor, input.kind, projectId, parentId);
  await assertNameFree(db, {
    kind: input.kind,
    projectId,
    parentId,
    name: input.name,
    actorId: actor.id,
  });

  const now = Date.now();
  const row: FolderRow = {
    id: ids.ulid(),
    kind: input.kind,
    projectId,
    parentId,
    name: input.name,
    createdBy: actor.id,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  await db.insert(folders).values(row).run();
  return toDto(row);
}

async function loadFolderForActor(
  db: Database,
  actor: FolderActor,
  id: string,
): Promise<FolderRow> {
  const folder = await db
    .select()
    .from(folders)
    .where(and(eq(folders.id, id), isNull(folders.deletedAt)))
    .get();
  if (!folder) throw new AppError('not_found');
  const access = folder.projectId ? await hasProjectAccess(db, actor, folder.projectId) : false;
  if (!canReadFolder(actor, folder, access)) throw new AppError('not_found');
  return folder;
}

export async function updateFolder(
  env: Env,
  actor: FolderActor,
  id: string,
  input: UpdateFolderInput,
): Promise<FolderDto> {
  if (input.name === undefined && input.parentId === undefined) {
    throw new AppError('validation_failed', 'Provide name or parentId');
  }
  const db = createDb(env.DB);
  const folder = await loadFolderForActor(db, actor, id);
  if (folder.projectId) {
    assertProjectWritable(await locateProject(db, actor, folder.projectId));
  }

  const parentId = input.parentId === undefined ? folder.parentId : input.parentId;
  if (parentId) {
    const parent = await resolveParent(db, actor, folder.kind, folder.projectId, parentId);
    await assertNoCycle(db, folder.id, parent);
  }
  const name = input.name ?? folder.name;
  await assertNameFree(
    db,
    {
      kind: folder.kind,
      projectId: folder.projectId,
      parentId,
      name,
      actorId: folder.createdBy,
    },
    folder.id,
  );

  const updated = await db
    .update(folders)
    .set({ name, parentId, updatedAt: Date.now() })
    .where(eq(folders.id, id))
    .returning()
    .get();
  return toDto(updated ?? { ...folder, name, parentId });
}

async function tableMissing(db: Database, name: string): Promise<boolean> {
  const row = await db.get<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name = ${name}`,
  );
  return !row;
}

async function folderIsEmpty(db: Database, id: string): Promise<boolean> {
  const child = await db.get<{ id: string }>(
    sql`select id from folders where parent_id = ${id} and deleted_at is null limit 1`,
  );
  if (child) return false;
  const note = await db.get<{ id: string }>(
    sql`select id from notes where folder_id = ${id} and deleted_at is null limit 1`,
  );
  if (note) return false;
  // Documents land in T032; before then the table does not exist.
  if (!(await tableMissing(db, 'documents'))) {
    const document = await db.get<{ id: string }>(
      sql`select id from documents where folder_id = ${id} and deleted_at is null limit 1`,
    );
    if (document) return false;
  }
  return true;
}

export async function deleteFolder(env: Env, actor: FolderActor, id: string): Promise<void> {
  const db = createDb(env.DB);
  const folder = await loadFolderForActor(db, actor, id);
  if (folder.projectId) {
    assertProjectWritable(await locateProject(db, actor, folder.projectId));
    if (folder.createdBy !== actor.id && !isAdmin(actor)) throw new AppError('forbidden');
  }
  if (!(await folderIsEmpty(db, id))) throw new AppError('folder_not_empty');

  const now = Date.now();
  await db.update(folders).set({ deletedAt: now, updatedAt: now }).where(eq(folders.id, id)).run();
}
