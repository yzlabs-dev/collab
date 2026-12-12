import {
  AppError,
  createIdGenerator,
  type CreateProjectInput,
  type ProjectDto,
  type ProjectMemberSummary,
  type UpdateProjectInput,
} from '@collab/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../db/client';
import { channelMembers, channels, projectMembers, projects, users } from '../db/schema';
import type { Env } from '../env';
import { assertProjectWritable, canAccessProject, requireAdmin, type Actor } from '../policy';
import { projectAccessSql } from '../policy/sql';
import { emitActivity, flushActivity } from './activity';
import { notifyMembershipChanged } from './channels';
import { getProjectProgress, getProjectProgressMany } from './milestones';

const ids = createIdGenerator();

export async function isProjectMember(db: Database, projectId: string, userId: string) {
  const row = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .get();
  return Boolean(row);
}

async function membersOf(db: Database, projectIds: string[]) {
  if (projectIds.length === 0) return new Map<string, ProjectMemberSummary[]>();
  // D1 allows at most 100 bound parameters per statement.
  const rows: { projectId: string; id: string; name: string; avatarUrl: string | null }[] = [];
  for (let index = 0; index < projectIds.length; index += 90) {
    const chunk = projectIds.slice(index, index + 90);
    rows.push(
      ...(await db
        .select({
          projectId: projectMembers.projectId,
          id: users.id,
          name: users.name,
          avatarUrl: users.avatarUrl,
        })
        .from(projectMembers)
        .innerJoin(users, eq(users.id, projectMembers.userId))
        .where(inArray(projectMembers.projectId, chunk))),
    );
  }

  const map = new Map<string, ProjectMemberSummary[]>();
  for (const row of rows) {
    const list = map.get(row.projectId) ?? [];
    list.push({ id: row.id, name: row.name, avatarUrl: row.avatarUrl });
    map.set(row.projectId, list);
  }
  return map;
}

function toDto(
  project: typeof projects.$inferSelect,
  members: ProjectMemberSummary[],
  progress = 0,
): ProjectDto {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    status: project.status,
    createdBy: project.createdBy,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    archivedAt: project.archivedAt,
    progress,
    members,
  };
}

export async function listProjects(
  env: Env,
  actor: Actor,
  includeArchived: boolean,
): Promise<ProjectDto[]> {
  const db = createDb(env.DB);
  const conditions = [projectAccessSql(actor.id, actor.role === 'admin', sql`projects.id`)];
  if (!includeArchived) {
    conditions.push(sql`projects.status = 'active'`);
  }
  const rows = await db
    .select()
    .from(projects)
    .where(and(...conditions))
    .orderBy(projects.createdAt);
  const members = await membersOf(
    db,
    rows.map((row) => row.id),
  );
  const progress = await getProjectProgressMany(
    env,
    rows.map((row) => row.id),
  );
  return rows.map((row) => toDto(row, members.get(row.id) ?? [], progress.get(row.id) ?? 0));
}

/** Returns the project or throws 404 for non-members (admins may always read). */
export async function getAccessibleProject(
  db: Database,
  actor: Actor,
  projectId: string,
): Promise<{ project: typeof projects.$inferSelect; members: ProjectMemberSummary[] }> {
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new AppError('not_found');
  const member = await isProjectMember(db, projectId, actor.id);
  if (!canAccessProject(actor, member)) throw new AppError('not_found');
  const members = await membersOf(db, [projectId]);
  return { project, members: members.get(projectId) ?? [] };
}

export async function projectDetail(
  db: Database,
  actor: Actor,
  projectId: string,
  env: Env,
): Promise<ProjectDto> {
  const { project, members } = await getAccessibleProject(db, actor, projectId);
  return toDto(project, members, await getProjectProgress(env, projectId));
}

export async function getProjectMilestoneCounts(
  env: Env,
  projectId: string,
): Promise<{ total: number; completed: number }> {
  const row = await createDb(env.DB).get<{ total: number; completed: number }>(
    sql`select count(*) as total,
          sum(case when status = 'completed' then 1 else 0 end) as completed
        from milestones where project_id = ${projectId} and deleted_at is null`,
  );
  return { total: row?.total ?? 0, completed: row?.completed ?? 0 };
}

/**
 * Lazy channel access for admins: opening a project joins them to its channels.
 * No-op for non-admins.
 */
export async function ensureAdminChannelAccess(
  env: Env,
  actor: Actor,
  projectId: string,
): Promise<void> {
  if (actor.role !== 'admin') return;
  const db = createDb(env.DB);
  const projectChannels = await channelsForProjectAudience(db, projectId);
  if (projectChannels.length === 0) return;
  await db
    .insert(channelMembers)
    .values(
      projectChannels.map((channel) => ({
        channelId: channel.id,
        userId: actor.id,
        joinedAt: Date.now(),
      })),
    )
    .onConflictDoNothing()
    .run();
  for (const channel of projectChannels) {
    await notifyMembershipChanged(env, channel.id);
  }
}

export async function createProject(
  env: Env,
  ctx: unknown,
  actor: Actor,
  input: CreateProjectInput,
): Promise<ProjectDto> {
  requireAdmin(actor);
  const db = createDb(env.DB);
  const memberIds = [...new Set(input.memberIds)];
  if (memberIds.length > 0) {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, memberIds), eq(users.status, 'active')));
    if (existing.length !== memberIds.length) {
      throw new AppError('validation_failed', 'Unknown or disabled member');
    }
  }

  const now = Date.now();
  const projectId = ids.ulid();
  const channelId = ids.ulid();
  const activity = emitActivity(env, ctx, {
    type: 'project.created',
    actorId: actor.id,
    projectId,
    entityType: 'project',
    entityId: projectId,
    payload: { name: input.name },
  });

  const statements: BatchItem<'sqlite'>[] = [
    db.insert(projects).values({
      id: projectId,
      name: input.name,
      description: input.description,
      status: 'active',
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    }),
    db.insert(channels).values({
      id: channelId,
      kind: 'project',
      projectId,
      name: 'general',
      topic: '',
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    }),
  ];
  if (memberIds.length > 0) {
    statements.push(
      db
        .insert(projectMembers)
        .values(
          memberIds.map((userId) => ({ projectId, userId, addedBy: actor.id, addedAt: now })),
        ),
      db
        .insert(channelMembers)
        .values(memberIds.map((userId) => ({ channelId, userId, joinedAt: now }))),
    );
  }
  statements.push(activity.insert);

  await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  await flushActivity(env, ctx, [activity.id]);

  return projectDetail(db, actor, projectId, env);
}

export async function updateProject(
  env: Env,
  actor: Actor,
  projectId: string,
  input: UpdateProjectInput,
): Promise<ProjectDto> {
  requireAdmin(actor);
  const db = createDb(env.DB);
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new AppError('not_found');
  assertProjectWritable(project);

  await db
    .update(projects)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      updatedAt: Date.now(),
    })
    .where(eq(projects.id, projectId))
    .run();
  return projectDetail(db, actor, projectId, env);
}

export async function setProjectArchived(
  env: Env,
  ctx: unknown,
  actor: Actor,
  projectId: string,
  archived: boolean,
): Promise<void> {
  requireAdmin(actor);
  const db = createDb(env.DB);
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new AppError('not_found');
  const already = project.status === (archived ? 'archived' : 'active');
  if (already) return;

  const now = Date.now();
  const activity = emitActivity(env, ctx, {
    type: archived ? 'project.archived' : 'project.unarchived',
    actorId: actor.id,
    projectId,
    entityType: 'project',
    entityId: projectId,
  });
  await db.batch([
    db
      .update(projects)
      .set({
        status: archived ? 'archived' : 'active',
        archivedAt: archived ? now : null,
        updatedAt: now,
      })
      .where(eq(projects.id, projectId)),
    activity.insert,
  ]);
  await flushActivity(env, ctx, [activity.id]);
}

/**
 * Channels a project member (or an admin who can access the project) joins:
 * every project channel plus public side chats. Private side chats stay limited
 * to their author. T032 adds document side chats here.
 */
async function channelsForProjectAudience(
  db: Database,
  projectId: string,
): Promise<{ id: string }[]> {
  return db.all<{ id: string }>(sql`
    select id from channels c
    where c.project_id = ${projectId}
      and c.deleted_at is null
      and (
        c.kind = 'project'
        or (
          c.kind = 'side'
          and (
            (
              c.parent_type = 'task'
              and exists (
                select 1 from tasks t
                where t.id = c.parent_id and t.visibility = 'public' and t.deleted_at is null
              )
            )
            or (
              c.parent_type = 'milestone'
              and exists (
                select 1 from milestones m where m.id = c.parent_id and m.deleted_at is null
              )
            )
          )
        )
      )
  `);
}

/** All channels tied to a project, including private side chats. */
async function projectChannels(db: Database, projectId: string) {
  return db.select({ id: channels.id }).from(channels).where(eq(channels.projectId, projectId));
}

export async function addProjectMember(
  env: Env,
  ctx: unknown,
  actor: Actor,
  projectId: string,
  userId: string,
): Promise<void> {
  requireAdmin(actor);
  const db = createDb(env.DB);
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new AppError('not_found');
  assertProjectWritable(project);

  const user = await db.select().from(users).where(eq(users.id, userId)).get();
  if (!user || user.status !== 'active') throw new AppError('not_found');
  if (await isProjectMember(db, projectId, userId)) {
    throw new AppError('already_member');
  }

  const now = Date.now();
  const activity = emitActivity(env, ctx, {
    type: 'project.member_added',
    actorId: actor.id,
    projectId,
    entityType: 'project',
    entityId: projectId,
    payload: { userId },
  });
  const channelRows = await channelsForProjectAudience(db, projectId);

  const statements: BatchItem<'sqlite'>[] = [
    db.insert(projectMembers).values({ projectId, userId, addedBy: actor.id, addedAt: now }),
  ];
  if (channelRows.length > 0) {
    statements.push(
      db
        .insert(channelMembers)
        .values(channelRows.map((channel) => ({ channelId: channel.id, userId, joinedAt: now }))),
    );
  }
  statements.push(activity.insert);
  await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  await flushActivity(env, ctx, [activity.id]);
  for (const channel of channelRows) {
    await notifyMembershipChanged(env, channel.id);
  }
}

export async function removeProjectMember(
  env: Env,
  ctx: unknown,
  actor: Actor,
  projectId: string,
  userId: string,
): Promise<void> {
  requireAdmin(actor);
  const db = createDb(env.DB);
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new AppError('not_found');
  assertProjectWritable(project);
  if (!(await isProjectMember(db, projectId, userId))) {
    throw new AppError('not_found');
  }

  const activity = emitActivity(env, ctx, {
    type: 'project.member_removed',
    actorId: actor.id,
    projectId,
    entityType: 'project',
    entityId: projectId,
    payload: { userId },
  });
  const channelRows = await projectChannels(db, projectId);

  const statements: BatchItem<'sqlite'>[] = [
    db
      .delete(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId))),
  ];
  if (channelRows.length > 0) {
    statements.push(
      db.delete(channelMembers).where(
        and(
          eq(channelMembers.userId, userId),
          inArray(
            channelMembers.channelId,
            channelRows.map((channel) => channel.id),
          ),
        ),
      ),
    );
  }
  statements.push(activity.insert);
  await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  await flushActivity(env, ctx, [activity.id]);
  for (const channel of channelRows) {
    await notifyMembershipChanged(env, channel.id, [userId]);
  }
}
