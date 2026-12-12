import {
  AppError,
  createIdGenerator,
  positionBetween,
  type CreateTaskInput,
  type MeProgressDto,
  type MoveTaskInput,
  type TaskDto,
  type TaskListDto,
  type TaskListQuery,
  type UpdateTaskInput,
} from '@collab/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../db/client';
import { projects, tasks, users } from '../db/schema';
import type { Env } from '../env';
import { canDelete, canEdit, canRead, isAdmin } from '../policy';
import { scopedReadSql } from '../policy/sql';
import { emitActivity, flushActivity, type PreparedActivity } from './activity';
import { archiveSideChatsForParent } from './channels';

const ids = createIdGenerator();

/** Integer percent; a zero denominator is 0%, never NaN. */
export function progressPercent(done: number, total: number): number {
  return total === 0 ? 0 : Math.round((done / total) * 100);
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  while (current) {
    const message = (current as { message?: unknown }).message;
    if (typeof message === 'string' && message.includes('UNIQUE')) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

type TaskRow = typeof tasks.$inferSelect;
type Actor = { id: string; role: 'admin' | 'member' };

export interface TaskWithAssignee extends TaskRow {
  assigneeName: string | null;
  assigneeAvatarUrl: string | null;
}

async function tableExists(db: Database, name: string): Promise<boolean> {
  const row = await db.get<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name = ${name}`,
  );
  return Boolean(row);
}

async function countFor(db: Database, table: 'todos' | 'task_comments', taskId: string) {
  if (!(await tableExists(db, table))) return 0;
  const column = table === 'todos' ? 'task_id' : 'task_id';
  const row = await db.get<{ count: number }>(
    sql`select count(*) as count from ${sql.raw(table)} where ${sql.raw(column)} = ${taskId} and deleted_at is null`,
  );
  return row?.count ?? 0;
}

function toDto(task: TaskWithAssignee, todosCount = 0, commentsCount = 0): TaskDto {
  return {
    id: task.id,
    projectId: task.projectId,
    milestoneId: task.milestoneId,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    assignee:
      task.assigneeId && task.assigneeName
        ? { id: task.assigneeId, name: task.assigneeName, avatarUrl: task.assigneeAvatarUrl }
        : null,
    dueDate: task.dueDate,
    position: task.position,
    visibility: task.visibility,
    createdBy: task.createdBy,
    version: task.version,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    completedAt: task.completedAt,
    todosCount,
    commentsCount,
  };
}

async function attachAssignees(db: Database, rows: TaskRow[]): Promise<TaskWithAssignee[]> {
  const assigneeIds = [...new Set(rows.map((row) => row.assigneeId).filter(Boolean))] as string[];
  if (assigneeIds.length === 0) {
    return rows.map((row) => ({ ...row, assigneeName: null, assigneeAvatarUrl: null }));
  }
  const people = await db
    .select({ id: users.id, name: users.name, avatarUrl: users.avatarUrl })
    .from(users)
    .where(inArray(users.id, assigneeIds));
  const byId = new Map(people.map((person) => [person.id, person]));
  return rows.map((row) => ({
    ...row,
    assigneeName: row.assigneeId ? (byId.get(row.assigneeId)?.name ?? null) : null,
    assigneeAvatarUrl: row.assigneeId ? (byId.get(row.assigneeId)?.avatarUrl ?? null) : null,
  }));
}

async function projectFor(db: Database, projectId: string) {
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new AppError('not_found');
  return project;
}

async function hasAccess(db: Database, actor: Actor, projectId: string): Promise<boolean> {
  if (isAdmin(actor)) return true;
  const row = await db.get<{ user_id: string }>(
    sql`select user_id from project_members where project_id = ${projectId} and user_id = ${actor.id}`,
  );
  return Boolean(row);
}

function assertWritable(project: typeof projects.$inferSelect | null): void {
  if (project && (project.archivedAt !== null || project.status === 'archived')) {
    throw new AppError('conflict', 'Project is archived', { reason: 'project_archived' });
  }
}

async function validateReferences(
  db: Database,
  actorId: string,
  projectId: string | null,
  milestoneId: string | null | undefined,
  assigneeId: string | null | undefined,
  visibility: 'private' | 'public',
): Promise<void> {
  if (milestoneId) {
    if (!projectId) {
      throw new AppError('validation_failed', 'A personal task cannot have a milestone', {
        field: 'milestoneId',
      });
    }
    const milestone = await db.get<{ project_id: string }>(
      sql`select project_id from milestones where id = ${milestoneId} and deleted_at is null`,
    );
    if (!milestone || milestone.project_id !== projectId) {
      throw new AppError('validation_failed', 'Milestone must belong to the task project', {
        field: 'milestoneId',
      });
    }
  }
  if (assigneeId) {
    if (visibility === 'private' && assigneeId === actorId) return;
    if (!projectId) {
      if (assigneeId !== actorId) {
        throw new AppError('validation_failed', 'Personal tasks can only be assigned to yourself', {
          field: 'assigneeId',
        });
      }
      return;
    }
    const member = await db.get<{ user_id: string }>(
      sql`select user_id from project_members where project_id = ${projectId} and user_id = ${assigneeId}`,
    );
    if (!member) {
      throw new AppError('validation_failed', 'Assignee must be a project member', {
        field: 'assigneeId',
      });
    }
    if (visibility === 'private' && assigneeId !== actorId) {
      throw new AppError(
        'validation_failed',
        'Private tasks can only be assigned to their author',
        {
          field: 'assigneeId',
        },
      );
    }
  }
}

async function appendPosition(
  db: Database,
  slot: string,
  status: TaskRow['status'],
): Promise<string> {
  const last = await db.get<{ position: string }>(
    sql`select position from tasks
        where coalesce(project_id, 'p:' || created_by) = ${slot}
          and status = ${status} and deleted_at is null
        order by position desc, id desc limit 1`,
  );
  return positionBetween(last?.position ?? null, null);
}

function slotFor(task: { projectId: string | null; createdBy: string }): string {
  return task.projectId ?? `p:${task.createdBy}`;
}

async function readableTaskRow(db: Database, actor: Actor, id: string): Promise<TaskRow | null> {
  const row = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, id), sql`${tasks.deletedAt} is null`))
    .get();
  if (!row) return null;
  const access = row.projectId ? await hasAccess(db, actor, row.projectId) : false;
  const readable = canRead(
    actor,
    {
      kind: 'task',
      projectId: row.projectId,
      visibility: row.visibility,
      createdBy: row.createdBy,
      deletedAt: row.deletedAt,
    },
    access,
  );
  return readable ? row : null;
}

/** Readability check for callers that only need a yes/no (e.g. attach rules). */
export async function isTaskReadable(env: Env, actor: Actor, id: string): Promise<boolean> {
  return (await readableTaskRow(createDb(env.DB), actor, id)) !== null;
}

async function loadTask(
  db: Database,
  actor: Actor,
  id: string,
): Promise<{ row: TaskWithAssignee; hasAccessToProject: boolean }> {
  const row = await readableTaskRow(db, actor, id);
  if (!row) throw new AppError('not_found');
  const access = row.projectId ? await hasAccess(db, actor, row.projectId) : false;
  const [withPerson] = await attachAssignees(db, [row]);
  return { row: withPerson!, hasAccessToProject: access };
}

export async function getTask(env: Env, actor: Actor, id: string): Promise<TaskDto> {
  const db = createDb(env.DB);
  const { row } = await loadTask(db, actor, id);
  const [todosCount, commentsCount] = await Promise.all([
    countFor(db, 'todos', id),
    countFor(db, 'task_comments', id),
  ]);
  return toDto(row, todosCount, commentsCount);
}

function listConditions(actor: Actor, query: TaskListQuery) {
  const conditions = [
    scopedReadSql(actor.id, actor.role === 'admin', {
      projectId: sql`tasks.project_id`,
      visibility: sql`tasks.visibility`,
      createdBy: sql`tasks.created_by`,
      deletedAt: sql`tasks.deleted_at`,
    }),
  ];
  if (query.scope === 'personal') conditions.push(sql`tasks.project_id is null`);
  if (query.scope === 'project') conditions.push(sql`tasks.project_id is not null`);
  if (query.projectId) conditions.push(sql`tasks.project_id = ${query.projectId}`);
  if (query.milestoneId) conditions.push(sql`tasks.milestone_id = ${query.milestoneId}`);
  if (query.assigneeId) {
    if (query.assigneeId === 'me') conditions.push(sql`tasks.assignee_id = ${actor.id}`);
    else conditions.push(sql`tasks.assignee_id = ${query.assigneeId}`);
  }
  if (query.status && query.status.length > 0) {
    const list = sql.join(
      query.status.map((status) => sql`${status}`),
      sql`, `,
    );
    conditions.push(sql`tasks.status in (${list})`);
  }
  if (query.priority && query.priority.length > 0) {
    const list = sql.join(
      query.priority.map((priority) => sql`${priority}`),
      sql`, `,
    );
    conditions.push(sql`tasks.priority in (${list})`);
  }
  if (query.dueBefore) conditions.push(sql`tasks.due_date <= ${query.dueBefore}`);
  if (query.dueAfter) conditions.push(sql`tasks.due_date >= ${query.dueAfter}`);
  if (query.q) {
    const match = query.q
      .split(/\s+/)
      .filter(Boolean)
      .map((term) => `"${term.replaceAll('"', '""')}"`)
      .join(' ');
    conditions.push(
      sql`exists (select 1 from tasks_fts where tasks_fts.rowid = tasks.rowid and tasks_fts match ${match})`,
    );
  }
  if (query.cursor) conditions.push(sql`tasks.id < ${query.cursor}`);
  return conditions;
}

export async function listTasks(
  env: Env,
  actor: Actor,
  query: TaskListQuery,
): Promise<TaskListDto> {
  const db = createDb(env.DB);
  if (query.scope === 'personal' && (query.projectId || query.milestoneId)) {
    throw new AppError('validation_failed', 'Personal lists cannot filter by project');
  }
  const conditions = listConditions(actor, query);

  if (query.view === 'board') {
    const limit = query.limit ?? 200;
    const nonDone = await db
      .select()
      .from(tasks)
      .where(and(...conditions, sql`tasks.status <> 'done'`))
      .orderBy(sql`tasks.position asc`, sql`tasks.id asc`)
      .limit(limit);
    let done: TaskRow[] = [];
    if (!query.status || query.status.includes('done')) {
      done = await db
        .select()
        .from(tasks)
        .where(and(...conditions, sql`tasks.status = 'done'`))
        .orderBy(sql`tasks.completed_at desc`, sql`tasks.id desc`)
        .limit(50);
    }
    const rows = await attachAssignees(db, [...nonDone, ...done]);
    return { items: rows.map((row) => toDto(row)), nextCursor: null };
  }

  const rows = await db
    .select()
    .from(tasks)
    .where(and(...conditions))
    .orderBy(sql`tasks.id desc`)
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const withPeople = await attachAssignees(db, page);
  return {
    items: withPeople.map((row) => toDto(row)),
    nextCursor: rows.length > query.limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export async function createTask(
  env: Env,
  ctx: unknown,
  actor: Actor,
  input: CreateTaskInput,
): Promise<TaskDto> {
  const db = createDb(env.DB);
  const projectId = input.projectId ?? null;
  const project = projectId ? await projectFor(db, projectId) : null;
  if (projectId && !(await hasAccess(db, actor, projectId))) throw new AppError('not_found');
  assertWritable(project);

  const visibility = projectId ? input.visibility : 'private';
  const assigneeId = input.assigneeId ?? null;
  await validateReferences(db, actor.id, projectId, input.milestoneId, assigneeId, visibility);

  if (!projectId && assigneeId && assigneeId !== actor.id) {
    throw new AppError('validation_failed', 'Personal tasks can only be assigned to yourself', {
      field: 'assigneeId',
    });
  }

  const now = Date.now();
  const slot = projectId ?? `p:${actor.id}`;
  const row: TaskRow = {
    id: ids.ulid(),
    projectId,
    milestoneId: input.milestoneId ?? null,
    title: input.title,
    description: input.description,
    status: input.status,
    priority: input.priority,
    assigneeId,
    dueDate: input.dueDate ?? null,
    position: '',
    visibility,
    createdBy: actor.id,
    version: 1,
    createdAt: now,
    updatedAt: now,
    completedAt: input.status === 'done' ? now : null,
    deletedAt: null,
  };

  const statements: BatchItem<'sqlite'>[] = [db.insert(tasks).values(row)];
  const activities: PreparedActivity[] = [];
  if (visibility === 'public' && projectId) {
    activities.push(
      emitActivity(env, ctx, {
        type: 'task.created',
        actorId: actor.id,
        projectId,
        entityType: 'task',
        entityId: row.id,
        payload: { title: row.title, ...(assigneeId ? { assigneeId } : {}) },
      }),
    );
    if (assigneeId) {
      activities.push(
        emitActivity(env, ctx, {
          type: 'task.assigned',
          actorId: actor.id,
          projectId,
          entityType: 'task',
          entityId: row.id,
          payload: { assigneeId },
        }),
      );
    }
  }
  for (const activity of activities) statements.push(activity.insert);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    row.position = await appendPosition(db, slot, input.status);
    try {
      await db.batch([db.insert(tasks).values(row), ...activities.map((a) => a.insert)] as [
        BatchItem<'sqlite'>,
        ...BatchItem<'sqlite'>[],
      ]);
      break;
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 7) throw error;
      await new Promise((resolve) => setTimeout(resolve, 3 + Math.random() * 20));
    }
  }
  await flushActivity(
    env,
    ctx,
    activities.map((activity) => activity.id),
  );

  const [withPerson] = await attachAssignees(db, [row]);
  return toDto(withPerson!);
}

export async function updateTask(
  env: Env,
  ctx: unknown,
  actor: Actor,
  id: string,
  input: UpdateTaskInput,
): Promise<TaskDto> {
  const db = createDb(env.DB);
  const { row } = await loadTask(db, actor, id);
  const access = row.projectId ? await hasAccess(db, actor, row.projectId) : false;
  if (
    !canEdit(
      actor,
      {
        kind: 'task',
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
  const project = row.projectId ? await projectFor(db, row.projectId) : null;
  assertWritable(project);

  const nextMilestone =
    input.milestoneId === undefined ? row.milestoneId : (input.milestoneId ?? null);
  const nextAssignee = input.assigneeId === undefined ? row.assigneeId : (input.assigneeId ?? null);
  await validateReferences(
    db,
    row.createdBy,
    row.projectId,
    nextMilestone,
    nextAssignee,
    row.visibility,
  );

  const now = Date.now();
  const nextStatus = input.status ?? row.status;
  const statusChanged = nextStatus !== row.status;
  const assignmentChanged = nextAssignee !== row.assigneeId;
  const version = row.version + 1;

  const buildStatement = (position: string) =>
    db
      .update(tasks)
      .set({
        title: input.title ?? row.title,
        description: input.description ?? row.description,
        status: nextStatus,
        priority: input.priority ?? row.priority,
        assigneeId: nextAssignee,
        dueDate: input.dueDate === undefined ? row.dueDate : input.dueDate,
        milestoneId: nextMilestone,
        position,
        completedAt:
          nextStatus === 'done' ? (row.completedAt ?? now) : statusChanged ? null : row.completedAt,
        updatedAt: now,
        version,
      })
      .where(and(eq(tasks.id, id), eq(tasks.version, input.version)));

  const activities: PreparedActivity[] = [];
  if (row.visibility === 'public' && row.projectId) {
    if (statusChanged) {
      activities.push(
        emitActivity(env, ctx, {
          type: 'task.status_changed',
          actorId: actor.id,
          projectId: row.projectId,
          entityType: 'task',
          entityId: id,
          payload: { from: row.status, to: nextStatus },
        }),
      );
    }
    if (assignmentChanged && nextAssignee) {
      activities.push(
        emitActivity(env, ctx, {
          type: 'task.assigned',
          actorId: actor.id,
          projectId: row.projectId,
          entityType: 'task',
          entityId: id,
          payload: { assigneeId: nextAssignee },
        }),
      );
    }
  }

  let updated: TaskRow | undefined;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const position = statusChanged
      ? await appendPosition(db, slotFor(row), nextStatus)
      : row.position;
    try {
      updated = await buildStatement(position).returning().get();
      break;
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 3 + Math.random() * 20));
    }
  }
  if (!updated) {
    const current = await loadTask(db, actor, id);
    throw new AppError('version_conflict', 'The task changed since you loaded it', {
      task: toDto(current.row),
    });
  }
  if (activities.length > 0) {
    await db.batch(
      activities.map((activity) => activity.insert) as [
        BatchItem<'sqlite'>,
        ...BatchItem<'sqlite'>[],
      ],
    );
    await flushActivity(
      env,
      ctx,
      activities.map((activity) => activity.id),
    );
  }
  const [withPerson] = await attachAssignees(db, [updated]);
  const [todosCount, commentsCount] = await Promise.all([
    countFor(db, 'todos', id),
    countFor(db, 'task_comments', id),
  ]);
  return toDto(withPerson!, todosCount, commentsCount);
}

export async function moveTask(
  env: Env,
  ctx: unknown,
  actor: Actor,
  id: string,
  input: MoveTaskInput,
): Promise<TaskDto> {
  const db = createDb(env.DB);
  const { row } = await loadTask(db, actor, id);
  const access = row.projectId ? await hasAccess(db, actor, row.projectId) : false;
  if (
    !canEdit(
      actor,
      {
        kind: 'task',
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
  assertWritable(row.projectId ? await projectFor(db, row.projectId) : null);

  const slot = slotFor(row);
  const statusChanged = input.status !== row.status;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      const rows = await db.all<{ id: string; position: string }>(
        sql`select id, position from tasks
            where coalesce(project_id, 'p:' || created_by) = ${slot}
              and status = ${input.status} and deleted_at is null
            order by position asc, id asc`,
      );
      if (input.afterId) {
        const target = rows.find((entry) => entry.id === input.afterId);
        if (!target) {
          throw new AppError('validation_failed', 'afterId must be a task in the target column', {
            field: 'afterId',
          });
        }
      }
      const ordered = rows.filter((entry) => entry.id !== id);
      const index =
        input.afterId === null ? 0 : ordered.findIndex((entry) => entry.id === input.afterId) + 1;
      const position = positionBetween(
        index === 0 ? null : (ordered[index - 1]?.position ?? null),
        ordered[index]?.position ?? null,
      );
      const now = Date.now();
      const updated = await db
        .update(tasks)
        .set({
          status: input.status,
          position,
          completedAt: input.status === 'done' ? (row.completedAt ?? now) : null,
          updatedAt: now,
          version: row.version + 1,
        })
        .where(eq(tasks.id, id))
        .returning()
        .get();

      if (statusChanged && row.visibility === 'public' && row.projectId) {
        const activity = emitActivity(env, ctx, {
          type: 'task.status_changed',
          actorId: actor.id,
          projectId: row.projectId,
          entityType: 'task',
          entityId: id,
          payload: { from: row.status, to: input.status },
        });
        await db.batch([activity.insert]);
        await flushActivity(env, ctx, [activity.id]);
      }
      const [withPerson] = await attachAssignees(db, [updated]);
      return toDto(withPerson!);
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 7) throw error;
      await new Promise((resolve) => setTimeout(resolve, 3 + Math.random() * 20));
    }
  }
  throw new AppError('conflict', 'Could not place the task, try again');
}

export async function publishTask(env: Env, actor: Actor, id: string): Promise<TaskDto> {
  const db = createDb(env.DB);
  const { row } = await loadTask(db, actor, id);
  if (row.createdBy !== actor.id) throw new AppError('forbidden');
  if (row.visibility === 'public') return getTask(env, actor, id);
  assertWritable(row.projectId ? await projectFor(db, row.projectId) : null);
  if (!row.projectId) {
    throw new AppError('validation_failed', 'Personal tasks cannot be published');
  }
  const updated = await db
    .update(tasks)
    .set({ visibility: 'public', updatedAt: Date.now(), version: row.version + 1 })
    .where(eq(tasks.id, id))
    .returning()
    .get();
  const [withPerson] = await attachAssignees(db, [updated]);
  return toDto(withPerson!);
}

export async function deleteTask(env: Env, actor: Actor, id: string): Promise<void> {
  const db = createDb(env.DB);
  const { row } = await loadTask(db, actor, id);
  const access = row.projectId ? await hasAccess(db, actor, row.projectId) : false;
  if (
    !canDelete(
      actor,
      {
        kind: 'task',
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
  assertWritable(row.projectId ? await projectFor(db, row.projectId) : null);
  const now = Date.now();
  await db.update(tasks).set({ deletedAt: now, updatedAt: now }).where(eq(tasks.id, id)).run();
  await archiveSideChatsForParent(env, 'task', id, now);
}

export async function getMemberProgress(
  env: Env,
  projectId: string,
): Promise<{ userId: string; name: string; done: number; total: number }[]> {
  const db = createDb(env.DB);
  return db.all<{ userId: string; name: string; done: number; total: number }>(
    sql`select pm.user_id as userId, u.name as name,
          count(t.id) as total,
          coalesce(sum(case when t.status = 'done' then 1 else 0 end), 0) as done
        from project_members pm
        join users u on u.id = pm.user_id
        left join tasks t on t.assignee_id = pm.user_id
          and t.project_id = pm.project_id
          and t.deleted_at is null
          and t.visibility = 'public'
        where pm.project_id = ${projectId}
        group by pm.user_id, u.name
        order by u.name`,
  );
}

export async function getTaskCounts(env: Env, projectId: string) {
  const db = createDb(env.DB);
  const row = await db.get<{ total: number; done: number }>(
    sql`select count(*) as total,
          coalesce(sum(case when status = 'done' then 1 else 0 end), 0) as done
        from tasks
        where project_id = ${projectId} and deleted_at is null and visibility = 'public'`,
  );
  return { total: row?.total ?? 0, done: row?.done ?? 0 };
}

export async function getMeProgress(env: Env, actor: Actor): Promise<MeProgressDto> {
  const db = createDb(env.DB);
  const rows = await db.all<{
    project_id: string;
    name: string;
    total: number;
    done: number;
  }>(
    sql`select p.id as project_id, p.name,
          count(t.id) as total,
          coalesce(sum(case when t.status = 'done' then 1 else 0 end), 0) as done
        from projects p
        join tasks t on t.project_id = p.id and t.deleted_at is null and t.visibility = 'public'
          and t.assignee_id = ${actor.id}
        where ${isAdmin(actor) ? sql`1 = 1` : sql`exists (select 1 from project_members pm where pm.project_id = p.id and pm.user_id = ${actor.id})`}
        group by p.id, p.name
        order by p.name`,
  );
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const done = rows.reduce((sum, row) => sum + row.done, 0);
  return {
    overall: { total, done, percent: progressPercent(done, total) },
    projects: rows.map((row) => ({
      projectId: row.project_id,
      name: row.name,
      total: row.total,
      done: row.done,
      percent: progressPercent(row.done, row.total),
    })),
  };
}
