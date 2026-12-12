import type { ChannelParent, ChannelParentType } from '@collab/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import {
  channels,
  documents,
  milestones,
  projectMembers,
  tasks,
  type ChannelRow,
} from '../db/schema';
import type { Env } from '../env';
import { canRead, isAdmin, type Actor } from '../policy';

/**
 * Side-chat parent helpers. A side chat inherits its parent's audience
 * (`REALTIME_CHAT.md` §8, D24/O18); these functions resolve the parent title
 * through the viewer's read permissions and keep lifecycle hooks in one place.
 */

interface ParentFacts {
  type: ChannelParentType;
  id: string;
  title: string;
  projectId: string | null;
  visibility: 'private' | 'public';
  createdBy: string;
  deletedAt: number | null;
}

export interface SideChatParentView {
  /** Present only when the viewer may still read the parent. */
  parent: ChannelParent | null;
  /**
   * The channel name. A side-chat name defaults to the parent title, so when
   * the parent is unreadable and the name was never changed we redact it too.
   */
  name: string | null;
}

function parentKey(type: ChannelParentType, id: string): string {
  return `${type}:${id}`;
}

async function projectAccessSet(
  db: Database,
  actor: Actor,
  projectIds: string[],
): Promise<Set<string>> {
  if (projectIds.length === 0) return new Set();
  if (isAdmin(actor)) return new Set(projectIds);
  const rows = await db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(and(eq(projectMembers.userId, actor.id), inArray(projectMembers.projectId, projectIds)));
  return new Set(rows.map((row) => row.projectId));
}

async function loadParentFacts(
  db: Database,
  type: ChannelParentType,
  ids: string[],
): Promise<Map<string, ParentFacts>> {
  const facts = new Map<string, ParentFacts>();
  if (ids.length === 0) return facts;

  if (type === 'task') {
    const rows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        projectId: tasks.projectId,
        visibility: tasks.visibility,
        createdBy: tasks.createdBy,
        deletedAt: tasks.deletedAt,
      })
      .from(tasks)
      .where(inArray(tasks.id, ids));
    for (const row of rows) facts.set(row.id, { ...row, type });
    return facts;
  }

  if (type === 'milestone') {
    const rows = await db
      .select({
        id: milestones.id,
        title: milestones.title,
        projectId: milestones.projectId,
        createdBy: milestones.createdBy,
        deletedAt: milestones.deletedAt,
      })
      .from(milestones)
      .where(inArray(milestones.id, ids));
    for (const row of rows) {
      facts.set(row.id, { ...row, visibility: 'public', type });
    }
    return facts;
  }

  const rows = await db
    .select({
      id: documents.id,
      title: documents.name,
      projectId: documents.projectId,
      visibility: documents.visibility,
      createdBy: documents.createdBy,
      deletedAt: documents.deletedAt,
    })
    .from(documents)
    .where(inArray(documents.id, ids));
  for (const row of rows) facts.set(row.id, { ...row, type });
  return facts;
}

/**
 * Resolves `parent` for every side chat in `rows`. Unreadable or deleted
 * parents are `null` and their title is never returned. Non-side rows are
 * ignored so callers can pass a whole channel list.
 */
export async function resolveSideChatParents(
  db: Database,
  actor: Actor,
  rows: ChannelRow[],
): Promise<Map<string, SideChatParentView>> {
  const views = new Map<string, SideChatParentView>();
  const idsByType: Record<ChannelParentType, string[]> = {
    task: [],
    milestone: [],
    document: [],
  };
  const sideRows = rows.filter(
    (row) => row.kind === 'side' && row.parentType !== null && row.parentId !== null,
  );
  for (const row of sideRows) {
    idsByType[row.parentType!].push(row.parentId!);
  }

  const facts = new Map<string, ParentFacts>();
  for (const type of ['task', 'milestone', 'document'] as const) {
    const byKey = await loadParentFacts(db, type, [...new Set(idsByType[type])]);
    for (const [id, value] of byKey) facts.set(parentKey(type, id), value);
  }
  const projectIds = [...new Set([...facts.values()].map((item) => item.projectId))].filter(
    (id): id is string => id !== null,
  );
  const access = await projectAccessSet(db, actor, projectIds);

  for (const row of sideRows) {
    const fact = facts.get(parentKey(row.parentType!, row.parentId!));
    if (!fact) {
      views.set(row.id, { parent: null, name: row.name });
      continue;
    }
    const readable = canRead(
      actor,
      {
        kind: fact.type,
        projectId: fact.projectId,
        visibility: fact.visibility,
        createdBy: fact.createdBy,
        deletedAt: fact.deletedAt,
      },
      fact.projectId ? access.has(fact.projectId) : false,
    );
    views.set(row.id, {
      parent: readable ? { type: fact.type, id: fact.id, title: fact.title } : null,
      name: readable || row.name !== fact.title ? row.name : null,
    });
  }
  return views;
}

/** Archives every live side chat of a parent; called from parent delete paths. */
export async function archiveSideChatsForParent(
  env: Env,
  parentType: ChannelParentType,
  parentId: string,
  now = Date.now(),
): Promise<number> {
  const result = await createDb(env.DB)
    .update(channels)
    .set({ archivedAt: now, updatedAt: now })
    .where(
      and(
        eq(channels.kind, 'side'),
        eq(channels.parentType, parentType),
        eq(channels.parentId, parentId),
        isNull(channels.deletedAt),
        isNull(channels.archivedAt),
      ),
    )
    .run();
  return result.meta.changes ?? 0;
}
