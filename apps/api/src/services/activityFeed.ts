import {
  AppError,
  renderActivitySummary,
  type ActivityEventType,
  type ActivityItemDto,
  type Page,
  type PageQuery,
} from '@collab/shared';
import { and, desc, eq, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import {
  activityEvents,
  calendarEvents,
  channelMembers,
  channels,
  invites,
  milestones,
  notes,
  projectMembers,
  projects,
  tasks,
  users,
} from '../db/schema';
import type { Env } from '../env';
import {
  canAccessProject,
  canRead,
  canReadChannel,
  isAdmin,
  type Actor,
  type ScopedKind,
} from '../policy';
import { projectAccessSql } from '../policy/sql';

type ActivityEventRow = typeof activityEvents.$inferSelect;

interface ScopedLookupRow {
  id: string;
  projectId: string | null;
  visibility: 'private' | 'public';
  createdBy: string;
  deletedAt: number | null;
  title: string;
}

interface DocumentLookupRow {
  id: string;
  projectId: string | null;
  visibility: 'private' | 'public';
  createdBy: string;
  deletedAt: number | null;
  title: string;
}

interface ResolvedEntity {
  title?: string;
  url?: string;
  deleted?: boolean;
  omit?: boolean;
}

type ScopedRead = { state: 'ok'; title: string } | { state: 'deleted' } | { state: 'omit' };

function readScopedRow(
  actor: Actor,
  kind: ScopedKind,
  row: ScopedLookupRow | undefined,
  projectIds: ReadonlyMap<string, string>,
): ScopedRead {
  // A private row must never reveal its existence to anyone but its author,
  // not even after it has been soft-deleted.
  if (row && row.visibility === 'private' && row.createdBy !== actor.id) {
    return { state: 'omit' };
  }
  if (!row) return { state: 'omit' };
  if (row.deletedAt !== null) return { state: 'deleted' };

  const hasProjectAccess = row.projectId !== null && projectIds.has(row.projectId);
  const readable = canRead(
    actor,
    {
      kind,
      projectId: row.projectId,
      visibility: row.visibility,
      createdBy: row.createdBy,
      deletedAt: row.deletedAt,
    },
    hasProjectAccess,
  );
  return readable ? { state: 'ok', title: row.title } : { state: 'omit' };
}

function parsePayload(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function maskEmail(email: string): string {
  const at = email.indexOf('@');
  return at > 0 ? `${email[0]}***${email.slice(at)}` : 'an email address';
}

async function loadAccessibleProjects(db: Database, actor: Actor): Promise<Map<string, string>> {
  const rows = isAdmin(actor)
    ? await db.select({ id: projects.id, name: projects.name }).from(projects)
    : await db
        .select({ id: projects.id, name: projects.name })
        .from(projects)
        .innerJoin(projectMembers, eq(projectMembers.projectId, projects.id))
        .where(eq(projectMembers.userId, actor.id));
  return new Map(rows.map((row) => [row.id, row.name]));
}

async function loadDocuments(db: Database, ids: string[]): Promise<DocumentLookupRow[]> {
  if (ids.length === 0) return [];
  // Documents land in T032; until then the table does not exist.
  const table = await db.get<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name = 'documents'`,
  );
  if (!table) return [];

  const placeholders = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
  const rows = await db.all<{
    id: string;
    project_id: string | null;
    visibility: 'private' | 'public';
    name: string;
    created_by: string;
    deleted_at: number | null;
  }>(
    sql`select id, project_id, visibility, name, created_by, deleted_at
        from documents where id in (${placeholders})`,
  );
  return rows.map((row) => ({
    id: row.id,
    projectId: row.project_id,
    visibility: row.visibility,
    createdBy: row.created_by,
    deletedAt: row.deleted_at,
    title: row.name,
  }));
}

function resolveEntity(
  actor: Actor,
  row: ActivityEventRow,
  payload: Record<string, unknown>,
  projectIds: ReadonlyMap<string, string>,
  lookups: {
    tasks: ReadonlyMap<string, ScopedLookupRow>;
    milestones: ReadonlyMap<string, ScopedLookupRow>;
    notes: ReadonlyMap<string, ScopedLookupRow>;
    documents: ReadonlyMap<string, DocumentLookupRow>;
    events: ReadonlyMap<string, ScopedLookupRow>;
    channels: ReadonlyMap<
      string,
      { name: string | null; projectId: string | null; deletedAt: number | null }
    >;
    channelIds: ReadonlySet<string>;
    invites: ReadonlyMap<string, string>;
    users: ReadonlyMap<string, string>;
  },
): ResolvedEntity {
  const id = row.entityId;

  switch (row.entityType) {
    case 'project': {
      const name = projectIds.get(id);
      return name === undefined ? { omit: true } : { title: name, url: `/projects/${id}` };
    }
    case 'task': {
      const task = lookups.tasks.get(id);
      const read = readScopedRow(actor, 'task', task, projectIds);
      if (read.state === 'omit') return { omit: true };
      if (read.state === 'deleted') return { deleted: true };
      const projectId = task?.projectId ?? null;
      return {
        title: read.title,
        url: projectId ? `/projects/${projectId}/tasks/${id}` : `/me/tasks/${id}`,
      };
    }
    case 'milestone': {
      const milestone = lookups.milestones.get(id);
      const read = readScopedRow(actor, 'milestone', milestone, projectIds);
      if (read.state === 'omit') return { omit: true };
      if (read.state === 'deleted') return { deleted: true };
      const projectId = milestone?.projectId ?? null;
      return {
        title: read.title,
        ...(projectId ? { url: `/projects/${projectId}/milestones` } : {}),
      };
    }
    case 'note': {
      const note = lookups.notes.get(id);
      const read = readScopedRow(actor, 'note', note, projectIds);
      if (read.state === 'omit') return { omit: true };
      if (read.state === 'deleted') return { deleted: true };
      const projectId = note?.projectId ?? null;
      return {
        title: read.title,
        url: projectId
          ? `/projects/${projectId}/notes?note=${encodeURIComponent(id)}`
          : `/me/notes?note=${encodeURIComponent(id)}`,
      };
    }
    case 'document': {
      const document = lookups.documents.get(id);
      const read = readScopedRow(actor, 'document', document, projectIds);
      if (read.state === 'omit') return { omit: true };
      if (read.state === 'deleted') return { deleted: true };
      const projectId = document?.projectId ?? null;
      return {
        title: read.title,
        url: projectId
          ? `/projects/${projectId}/documents?document=${encodeURIComponent(id)}`
          : `/me/documents?document=${encodeURIComponent(id)}`,
      };
    }
    case 'calendar_event': {
      const event = lookups.events.get(id);
      const read = readScopedRow(actor, 'calendar_event', event, projectIds);
      if (read.state === 'omit') return { omit: true };
      if (read.state === 'deleted') return { deleted: true };
      const projectId = event?.projectId ?? null;
      return {
        title: read.title,
        url: projectId
          ? `/projects/${projectId}/calendar?event=${encodeURIComponent(id)}`
          : `/calendar?event=${encodeURIComponent(id)}`,
      };
    }
    case 'channel': {
      const channel = lookups.channels.get(id);
      if (!channel) return { omit: true };
      if (channel.deletedAt !== null) return { deleted: true };
      if (!canReadChannel(actor, lookups.channelIds.has(id))) return {};
      return {
        title: channel.name ?? 'channel',
        url: channel.projectId
          ? `/projects/${channel.projectId}/chat?channel=${encodeURIComponent(id)}`
          : `/chat?channel=${encodeURIComponent(id)}`,
      };
    }
    case 'invite': {
      const email = lookups.invites.get(id);
      return { ...(email ? { title: maskEmail(email) } : {}), url: '/admin/invites' };
    }
    case 'user': {
      const name = lookups.users.get(id);
      return { ...(name ? { title: name } : {}), url: '/admin/members' };
    }
    case 'message': {
      const channelId = typeof payload.channelId === 'string' ? payload.channelId : null;
      const messageId = typeof payload.messageId === 'string' ? payload.messageId : id;
      return channelId
        ? {
            url: `/chat/${encodeURIComponent(channelId)}?around=${encodeURIComponent(messageId)}`,
          }
        : {};
    }
    case 'reminder':
      return { url: '/me/reminders' };
    default:
      return {};
  }
}

async function resolvePage(
  env: Env,
  actor: Actor,
  rows: ActivityEventRow[],
  limit: number,
): Promise<Page<ActivityItemDto>> {
  const page = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  if (page.length === 0) return { items: [], nextCursor: null };

  const db = createDb(env.DB);
  const byType = new Map<string, Set<string>>();
  const actorIds = new Set<string>();
  for (const row of page) {
    const ids = byType.get(row.entityType) ?? new Set<string>();
    ids.add(row.entityId);
    byType.set(row.entityType, ids);
    if (row.actorId) actorIds.add(row.actorId);
  }
  const idsFor = (type: string): string[] => [...(byType.get(type) ?? [])];

  const taskIds = idsFor('task');
  const milestoneIds = idsFor('milestone');
  const noteIds = idsFor('note');
  const documentIds = idsFor('document');
  const eventIds = idsFor('calendar_event');
  const channelIds = idsFor('channel');
  const inviteIds = idsFor('invite');
  const userEntityIds = idsFor('user');
  for (const id of userEntityIds) actorIds.add(id);

  const [
    projectIds,
    taskRows,
    milestoneRows,
    noteRows,
    eventRows,
    channelRows,
    membershipRows,
    inviteRows,
    userRows,
    documentRows,
  ] = await Promise.all([
    loadAccessibleProjects(db, actor),
    taskIds.length
      ? db
          .select({
            id: tasks.id,
            projectId: tasks.projectId,
            visibility: tasks.visibility,
            createdBy: tasks.createdBy,
            deletedAt: tasks.deletedAt,
            title: tasks.title,
          })
          .from(tasks)
          .where(inArray(tasks.id, taskIds))
      : Promise.resolve([]),
    milestoneIds.length
      ? db
          .select({
            id: milestones.id,
            projectId: milestones.projectId,
            createdBy: milestones.createdBy,
            deletedAt: milestones.deletedAt,
            title: milestones.title,
          })
          .from(milestones)
          .where(inArray(milestones.id, milestoneIds))
      : Promise.resolve([]),
    noteIds.length
      ? db
          .select({
            id: notes.id,
            projectId: notes.projectId,
            visibility: notes.visibility,
            createdBy: notes.createdBy,
            deletedAt: notes.deletedAt,
            title: notes.title,
          })
          .from(notes)
          .where(inArray(notes.id, noteIds))
      : Promise.resolve([]),
    eventIds.length
      ? db
          .select({
            id: calendarEvents.id,
            projectId: calendarEvents.projectId,
            visibility: calendarEvents.visibility,
            createdBy: calendarEvents.createdBy,
            deletedAt: calendarEvents.deletedAt,
            title: calendarEvents.title,
          })
          .from(calendarEvents)
          .where(inArray(calendarEvents.id, eventIds))
      : Promise.resolve([]),
    channelIds.length
      ? db
          .select({
            id: channels.id,
            name: channels.name,
            projectId: channels.projectId,
            deletedAt: channels.deletedAt,
          })
          .from(channels)
          .where(inArray(channels.id, channelIds))
      : Promise.resolve([]),
    channelIds.length
      ? db
          .select({ channelId: channelMembers.channelId })
          .from(channelMembers)
          .where(
            and(eq(channelMembers.userId, actor.id), inArray(channelMembers.channelId, channelIds)),
          )
      : Promise.resolve([]),
    inviteIds.length
      ? db
          .select({ id: invites.id, email: invites.email })
          .from(invites)
          .where(inArray(invites.id, inviteIds))
      : Promise.resolve([]),
    actorIds.size
      ? db
          .select({ id: users.id, name: users.name, avatarUrl: users.avatarUrl })
          .from(users)
          .where(inArray(users.id, [...actorIds]))
      : Promise.resolve([]),
    loadDocuments(db, documentIds),
  ]);

  const taskMap = new Map(taskRows.map((row) => [row.id, row]));
  const milestoneMap = new Map(
    milestoneRows.map((row) => [row.id, { ...row, visibility: 'public' as const }]),
  );
  const noteMap = new Map(noteRows.map((row) => [row.id, row]));
  const eventMap = new Map(eventRows.map((row) => [row.id, row]));
  const documentMap = new Map(documentRows.map((row) => [row.id, row]));
  const channelMap = new Map(channelRows.map((row) => [row.id, row]));
  const channelMemberIds = new Set(membershipRows.map((row) => row.channelId));
  const inviteMap = new Map(inviteRows.map((row) => [row.id, row.email]));
  const actorMap = new Map(userRows.map((row) => [row.id, row]));
  const userNames = new Map(userRows.map((row) => [row.id, row.name]));

  const lookups = {
    tasks: taskMap,
    milestones: milestoneMap,
    notes: noteMap,
    documents: documentMap,
    events: eventMap,
    channels: channelMap,
    channelIds: channelMemberIds,
    invites: inviteMap,
    users: userNames,
  };

  const items: ActivityItemDto[] = [];
  for (const row of page) {
    const payload = parsePayload(row.payload);
    const resolved = resolveEntity(actor, row, payload, projectIds, lookups);
    if (resolved.omit) continue;

    const eventActor = row.actorId ? actorMap.get(row.actorId) : undefined;
    items.push({
      id: row.id,
      type: row.type,
      actor: eventActor
        ? {
            id: eventActor.id,
            name: eventActor.name,
            avatarUrl: eventActor.avatarUrl ?? null,
          }
        : null,
      entity: {
        type: row.entityType,
        id: row.entityId,
        ...(resolved.title !== undefined ? { title: resolved.title } : {}),
        ...(resolved.url !== undefined ? { url: resolved.url } : {}),
      },
      createdAt: row.createdAt,
      summary: renderActivitySummary({
        type: row.type as ActivityEventType,
        actorName: eventActor?.name,
        title: resolved.title,
        deleted: resolved.deleted,
      }),
    });
  }

  return {
    items,
    nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
  };
}

async function fetchRows(
  db: Database,
  condition: SQL,
  query: PageQuery,
): Promise<ActivityEventRow[]> {
  const conditions = [condition];
  if (query.cursor) conditions.push(lt(activityEvents.id, query.cursor));
  return db
    .select()
    .from(activityEvents)
    .where(and(...conditions))
    .orderBy(desc(activityEvents.id))
    .limit(query.limit + 1);
}

/** `GET /projects/:id/activity`: project-audience events, newest first. */
export async function listProjectActivity(
  env: Env,
  actor: Actor,
  projectId: string,
  query: PageQuery,
): Promise<Page<ActivityItemDto>> {
  const db = createDb(env.DB);
  const project = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId))
    .get();
  if (!project) throw new AppError('not_found');
  const membership = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, actor.id)))
    .get();
  if (!canAccessProject(actor, Boolean(membership))) throw new AppError('not_found');

  const rows = await fetchRows(
    db,
    and(eq(activityEvents.audience, 'project'), eq(activityEvents.projectId, projectId))!,
    query,
  );
  return resolvePage(env, actor, rows, query.limit);
}

/** `GET /activity`: the actor's personal feed across projects and admin events. */
export async function listPersonalActivity(
  env: Env,
  actor: Actor,
  query: PageQuery,
): Promise<Page<ActivityItemDto>> {
  const db = createDb(env.DB);
  const scope = or(
    and(
      eq(activityEvents.audience, 'project'),
      projectAccessSql(actor.id, isAdmin(actor), sql`${activityEvents.projectId}`),
    ),
    and(eq(activityEvents.audience, 'user'), eq(activityEvents.audienceUserId, actor.id)),
    ...(isAdmin(actor) ? [eq(activityEvents.audience, 'admins')] : []),
  );
  if (!scope) return { items: [], nextCursor: null };

  const rows = await fetchRows(db, scope, query);
  return resolvePage(env, actor, rows, query.limit);
}
