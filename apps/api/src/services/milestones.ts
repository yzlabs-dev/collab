import {
  AppError,
  createIdGenerator,
  positionBetween,
  type CreateMilestoneInput,
  type MilestoneDto,
  type UpdateMilestoneInput,
} from '@collab/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../db/client';
import { milestones, projects } from '../db/schema';
import type { Env } from '../env';
import { canAccessProject, isAdmin, type Actor } from '../policy';
import { emitActivity, flushActivity, type PreparedActivity } from './activity';
import { archiveSideChatsForParent } from './channels';

const ids = createIdGenerator();

/** Tasks arrive in T022; before that every milestone reports zero. */
async function tasksTableExists(db: Database): Promise<boolean> {
  const row = await db.get<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name = 'tasks'`,
  );
  return Boolean(row);
}

async function statsByMilestone(
  db: Database,
  projectId: string,
): Promise<Map<string, { total: number; done: number }>> {
  if (!(await tasksTableExists(db))) return new Map();
  const rows = await db.all<{ milestone_id: string; total: number; done: number }>(
    sql`select milestone_id, count(*) as total,
          sum(case when status = 'done' then 1 else 0 end) as done
        from tasks
        where project_id = ${projectId}
          and deleted_at is null
          and visibility = 'public'
          and milestone_id is not null
        group by milestone_id`,
  );
  return new Map(rows.map((row) => [row.milestone_id, { total: row.total, done: row.done }]));
}

function percentOf(done: number, total: number): number {
  return total === 0 ? 0 : Math.round((done / total) * 100);
}

type MilestoneRow = typeof milestones.$inferSelect;

function toDto(
  row: MilestoneRow,
  counts: { total: number; done: number } = { total: 0, done: 0 },
): MilestoneDto {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    description: row.description,
    dueDate: row.dueDate,
    status: row.status,
    completedAt: row.completedAt,
    position: row.position,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    percent: percentOf(counts.done, counts.total),
    taskCounts: counts,
  };
}

async function isMember(db: Database, projectId: string, userId: string): Promise<boolean> {
  const row = await db.get<{ user_id: string }>(
    sql`select user_id from project_members where project_id = ${projectId} and user_id = ${userId}`,
  );
  return Boolean(row);
}

async function accessibleProject(db: Database, actor: Actor, projectId: string) {
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new AppError('not_found');
  if (!canAccessProject(actor, (await memberSet(db, projectId)).has(actor.id))) {
    throw new AppError('not_found');
  }
  return project;
}

async function memberSet(db: Database, projectId: string) {
  const rows = await db.all<{ user_id: string }>(
    sql`select user_id from project_members where project_id = ${projectId}`,
  );
  return new Set(rows.map((row) => row.user_id));
}

async function loadMilestone(db: Database, actor: Actor, id: string) {
  const row = await db
    .select()
    .from(milestones)
    .where(and(eq(milestones.id, id), isNull(milestones.deletedAt)))
    .get();
  if (!row) throw new AppError('not_found');
  const project = await accessibleProject(db, actor, row.projectId);
  return { row, project };
}

function assertWritable(
  project: typeof projects.$inferSelect,
  actor: Actor,
  member: boolean,
): void {
  if (project.archivedAt !== null || project.status === 'archived') {
    throw new AppError('conflict', 'Project is archived', { reason: 'project_archived' });
  }
  if (!member && !isAdmin(actor)) {
    throw new AppError('forbidden');
  }
}

async function nextPosition(db: Database, projectId: string): Promise<string | null> {
  const last = await db
    .select({ position: milestones.position })
    .from(milestones)
    .where(and(eq(milestones.projectId, projectId), isNull(milestones.deletedAt)))
    .orderBy(sql`${milestones.position} desc`, sql`${milestones.id} desc`)
    .limit(1)
    .get();
  return last?.position ?? null;
}

export async function listMilestones(env: Env, actor: Actor, projectId: string) {
  const db = createDb(env.DB);
  await accessibleProject(db, actor, projectId);
  const rows = await db
    .select()
    .from(milestones)
    .where(and(eq(milestones.projectId, projectId), isNull(milestones.deletedAt)))
    .orderBy(asc(sql`${milestones.position}`), asc(milestones.id));
  const stats = await statsByMilestone(db, projectId);
  return rows.map((row) => toDto(row, stats.get(row.id)));
}

export async function getMilestone(env: Env, actor: Actor, id: string): Promise<MilestoneDto> {
  const db = createDb(env.DB);
  const { row } = await loadMilestone(db, actor, id);
  const stats = await statsByMilestone(db, row.projectId);
  return toDto(row, stats.get(row.id));
}

export async function createMilestone(
  env: Env,
  ctx: unknown,
  actor: Actor,
  projectId: string,
  input: CreateMilestoneInput,
): Promise<MilestoneDto> {
  const db = createDb(env.DB);
  const project = await accessibleProject(db, actor, projectId);
  assertWritable(project, actor, await isMember(db, projectId, actor.id));

  const now = Date.now();
  const inserted: MilestoneRow = {
    id: ids.ulid(),
    projectId,
    title: input.title,
    description: input.description,
    dueDate: input.dueDate ?? null,
    status: 'open',
    completedAt: null,
    position: positionBetween(await nextPosition(db, projectId), null),
    createdBy: actor.id,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  const activity = emitActivity(env, ctx, {
    type: 'milestone.created',
    actorId: actor.id,
    projectId,
    entityType: 'milestone',
    entityId: inserted.id,
    payload: { title: inserted.title },
  });
  await db.batch([db.insert(milestones).values(inserted), activity.insert]);
  await flushActivity(env, ctx, [activity.id]);
  return toDto(inserted);
}

export async function updateMilestone(
  env: Env,
  ctx: unknown,
  actor: Actor,
  id: string,
  input: UpdateMilestoneInput,
): Promise<MilestoneDto> {
  const db = createDb(env.DB);
  const { row, project } = await loadMilestone(db, actor, id);
  assertWritable(project, actor, await isMember(db, row.projectId, actor.id));

  const now = Date.now();
  const completing = input.status === 'completed' && row.status !== 'completed';
  const reopening = input.status === 'open' && row.status === 'completed';
  const statement = db
    .update(milestones)
    .set({
      title: input.title ?? row.title,
      description: input.description ?? row.description,
      dueDate: input.dueDate === undefined ? row.dueDate : input.dueDate,
      status: input.status ?? row.status,
      completedAt: completing ? now : reopening ? null : row.completedAt,
      updatedAt: now,
    })
    .where(eq(milestones.id, id));

  let activity: PreparedActivity | null = null;
  if (completing) {
    activity = emitActivity(env, ctx, {
      type: 'milestone.completed',
      actorId: actor.id,
      projectId: row.projectId,
      entityType: 'milestone',
      entityId: id,
      payload: { title: row.title },
    });
  }
  await db.batch(
    (activity ? [statement, activity.insert] : [statement]) as [
      BatchItem<'sqlite'>,
      ...BatchItem<'sqlite'>[],
    ],
  );
  if (activity) await flushActivity(env, ctx, [activity.id]);
  const updated = await db.select().from(milestones).where(eq(milestones.id, id)).get();
  if (!updated) throw new AppError('not_found');

  const stats = await statsByMilestone(db, row.projectId);
  return toDto(updated, stats.get(updated.id));
}

export async function moveMilestone(
  env: Env,
  actor: Actor,
  id: string,
  afterId: string | null,
): Promise<MilestoneDto> {
  const db = createDb(env.DB);
  const { row, project } = await loadMilestone(db, actor, id);
  assertWritable(project, actor, await isMember(db, row.projectId, actor.id));

  if (afterId !== null) {
    if (afterId === id) {
      throw new AppError('validation_failed', 'A milestone cannot follow itself', {
        field: 'afterId',
      });
    }
    const after = await db
      .select({ id: milestones.id })
      .from(milestones)
      .where(
        and(
          eq(milestones.id, afterId),
          eq(milestones.projectId, row.projectId),
          isNull(milestones.deletedAt),
        ),
      )
      .get();
    if (!after) throw new AppError('not_found');
  }

  const siblings = await db
    .select({ id: milestones.id, position: milestones.position })
    .from(milestones)
    .where(and(eq(milestones.projectId, row.projectId), isNull(milestones.deletedAt)))
    .orderBy(asc(sql`${milestones.position}`), asc(milestones.id));

  const ordered = siblings.filter((entry) => entry.id !== id);
  const index = afterId === null ? 0 : ordered.findIndex((entry) => entry.id === afterId) + 1;
  const position = positionBetween(
    index === 0 ? null : (ordered[index - 1]?.position ?? null),
    ordered[index]?.position ?? null,
  );

  const updated = await db
    .update(milestones)
    .set({ position, updatedAt: Date.now() })
    .where(eq(milestones.id, id))
    .returning()
    .get();
  const stats = await statsByMilestone(db, row.projectId);
  return toDto(updated, stats.get(updated.id));
}

export async function deleteMilestone(env: Env, actor: Actor, id: string): Promise<void> {
  const db = createDb(env.DB);
  const { row, project } = await loadMilestone(db, actor, id);
  if (row.createdBy !== actor.id && !isAdmin(actor)) {
    throw new AppError('forbidden');
  }
  assertWritable(project, actor, true);

  const now = Date.now();
  const statements = [
    env.DB.prepare('update milestones set deleted_at = ?, updated_at = ? where id = ?').bind(
      now,
      now,
      id,
    ),
  ];
  if (await tasksTableExists(db)) {
    statements.push(
      env.DB.prepare('update tasks set milestone_id = null where milestone_id = ?').bind(id),
    );
  }
  await env.DB.batch(statements);
  await archiveSideChatsForParent(env, 'milestone', id, now);
}

/** Completed milestones over non-deleted milestones; zero milestones → 0. */
export async function getProjectProgress(env: Env, projectId: string): Promise<number> {
  const db = createDb(env.DB);
  const row = await db.get<{ total: number; completed: number }>(
    sql`select count(*) as total,
          sum(case when status = 'completed' then 1 else 0 end) as completed
        from milestones where project_id = ${projectId} and deleted_at is null`,
  );
  return percentOf(row?.completed ?? 0, row?.total ?? 0);
}

export async function getProjectProgressMany(
  env: Env,
  projectIds: string[],
): Promise<Map<string, number>> {
  if (projectIds.length === 0) return new Map();
  const db = createDb(env.DB);
  const map = new Map<string, number>();
  // D1 allows at most 100 bound parameters per statement.
  for (let index = 0; index < projectIds.length; index += 90) {
    const chunk = projectIds.slice(index, index + 90);
    const rows = await db.all<{ project_id: string; total: number; completed: number }>(
      sql`select project_id, count(*) as total,
            sum(case when status = 'completed' then 1 else 0 end) as completed
          from milestones
          where deleted_at is null and project_id in (${sql.join(
            chunk.map((projectId) => sql`${projectId}`),
            sql`, `,
          )})
          group by project_id`,
    );
    for (const row of rows) map.set(row.project_id, percentOf(row.completed, row.total));
  }
  return new Map(projectIds.map((projectId) => [projectId, map.get(projectId) ?? 0]));
}
