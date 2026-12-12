import {
  AppError,
  createIdGenerator,
  parseDateOnly,
  positionBetween,
  type CreateTodoInput,
  type MoveTodoInput,
  type TodoDto,
  type TodoListDto,
  type TodoListQuery,
  type UpdateTodoInput,
} from '@collab/shared';
import { and, eq, sql } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import { tasks, todos, type TodoRow } from '../db/schema';
import type { Env } from '../env';
import { isTaskReadable } from './tasks';

const ids = createIdGenerator();

const now = () => Date.now();

function toDto(row: TodoRow, task: { id: string; title: string } | null): TodoDto {
  return {
    id: row.id,
    task,
    text: row.text,
    done: row.done,
    dueDate: row.dueDate,
    position: row.position,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    doneAt: row.doneAt,
  };
}

function dueValue(dueDate: string | null | undefined): string | null {
  if (dueDate === undefined || dueDate === null) return null;
  parseDateOnly(dueDate);
  return dueDate;
}

async function loadOwned(db: Database, ownerId: string, id: string): Promise<TodoRow> {
  const row = await db
    .select()
    .from(todos)
    .where(and(eq(todos.id, id), eq(todos.ownerId, ownerId), sql`${todos.deletedAt} is null`))
    .get();
  if (!row) throw new AppError('not_found');
  return row;
}

async function appendPosition(
  db: Database,
  ownerId: string,
  taskId: string | null,
): Promise<string> {
  const last = await db.get<{ position: string }>(
    sql`select position from todos
        where owner_id = ${ownerId}
          and ${taskId === null ? sql`task_id is null` : sql`task_id = ${taskId}`}
          and deleted_at is null
        order by position desc, id desc limit 1`,
  );
  return positionBetween(last?.position ?? null, null);
}

async function nextPositionAfter(
  db: Database,
  ownerId: string,
  taskId: string | null,
  afterId: string | null,
): Promise<string> {
  const scope = taskId === null ? sql`task_id is null` : sql`task_id = ${taskId}`;
  if (afterId === null) {
    const first = await db.get<{ position: string }>(
      sql`select position from todos
          where owner_id = ${ownerId} and ${scope} and deleted_at is null
          order by position asc, id asc limit 1`,
    );
    return positionBetween(null, first?.position ?? null);
  }
  const after = await db.get<{ position: string }>(
    sql`select position from todos
        where id = ${afterId} and owner_id = ${ownerId} and ${scope} and deleted_at is null`,
  );
  if (!after)
    throw new AppError('validation_failed', 'afterId must be one of your todos', {
      field: 'afterId',
    });
  const next = await db.get<{ position: string }>(
    sql`select position from todos
        where owner_id = ${ownerId} and ${scope} and deleted_at is null
          and position > ${after.position}
        order by position asc, id asc limit 1`,
  );
  return positionBetween(after.position, next?.position ?? null);
}

async function taskSummary(
  env: Env,
  db: Database,
  actor: { id: string; role: 'admin' | 'member' },
  taskId: string | null,
): Promise<{ id: string; title: string } | null> {
  if (!taskId) return null;
  const row = await db
    .select({ id: tasks.id, title: tasks.title })
    .from(tasks)
    .where(and(eq(tasks.id, taskId), sql`${tasks.deletedAt} is null`))
    .get();
  if (!row) return null;
  return (await isTaskReadable(env, actor, taskId)) ? row : null;
}

export async function listTodos(
  env: Env,
  actor: { id: string; role: 'admin' | 'member' },
  query: TodoListQuery,
): Promise<TodoListDto> {
  const db = createDb(env.DB);
  const conditions = [eq(todos.ownerId, actor.id), sql`${todos.deletedAt} is null`];
  if (query.taskId) conditions.push(eq(todos.taskId, query.taskId));
  if (query.standalone) conditions.push(sql`${todos.taskId} is null`);
  if (query.done !== undefined) conditions.push(eq(todos.done, query.done));
  const rows = await db
    .select()
    .from(todos)
    .where(and(...conditions))
    .orderBy(todos.position, todos.id);

  const taskRows = new Map<string, { id: string; title: string }>();
  for (const row of rows) {
    if (!row.taskId || taskRows.has(row.taskId)) continue;
    const summary = await taskSummary(env, db, actor, row.taskId);
    if (summary) taskRows.set(summary.id, summary);
  }
  return {
    items: rows.map((row) => toDto(row, row.taskId ? (taskRows.get(row.taskId) ?? null) : null)),
  };
}

export async function createTodo(
  env: Env,
  actor: { id: string; role: 'admin' | 'member' },
  input: CreateTodoInput,
): Promise<TodoDto> {
  const db = createDb(env.DB);
  let taskId: string | null = null;
  if (input.taskId) {
    const readable = await isTaskReadable(env, actor, input.taskId);
    if (!readable) throw new AppError('not_found', 'Task not found');
    taskId = input.taskId;
  }
  const timestamp = now();
  const row = {
    id: ids.ulid(),
    ownerId: actor.id,
    taskId,
    text: input.text,
    done: false,
    dueDate: dueValue(input.dueDate),
    position: await appendPosition(db, actor.id, taskId),
    createdAt: timestamp,
    updatedAt: timestamp,
    doneAt: null,
    deletedAt: null,
  };
  await db.insert(todos).values(row);
  const task = taskId ? await taskSummary(env, db, actor, taskId) : null;
  return toDto(row, task);
}

export async function updateTodo(
  env: Env,
  actor: { id: string; role: 'admin' | 'member' },
  id: string,
  input: UpdateTodoInput,
): Promise<TodoDto> {
  const db = createDb(env.DB);
  const current = await loadOwned(db, actor.id, id);
  const timestamp = now();
  const patch: Partial<typeof todos.$inferInsert> = { updatedAt: timestamp };
  if (input.text !== undefined) patch.text = input.text;
  if (input.dueDate !== undefined) patch.dueDate = dueValue(input.dueDate);
  if (input.done !== undefined) {
    patch.done = input.done;
    patch.doneAt = input.done !== current.done ? (input.done ? timestamp : null) : current.doneAt;
  }
  await db.update(todos).set(patch).where(eq(todos.id, id));
  const updated = (await db.select().from(todos).where(eq(todos.id, id)).get())!;
  return toDto(updated, updated.taskId ? await taskSummary(env, db, actor, updated.taskId) : null);
}

export async function moveTodo(
  env: Env,
  actor: { id: string; role: 'admin' | 'member' },
  id: string,
  input: MoveTodoInput,
): Promise<TodoDto> {
  const db = createDb(env.DB);
  const current = await loadOwned(db, actor.id, id);
  if (input.afterId === id) {
    throw new AppError('validation_failed', 'afterId cannot be the moved todo', {
      field: 'afterId',
    });
  }
  const timestamp = now();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const position = await nextPositionAfter(db, actor.id, current.taskId, input.afterId);
    try {
      await db
        .update(todos)
        .set({ position, updatedAt: timestamp })
        .where(and(eq(todos.id, id), eq(todos.ownerId, actor.id)));
      const updated = (await db.select().from(todos).where(eq(todos.id, id)).get())!;
      return toDto(
        updated,
        updated.taskId ? await taskSummary(env, db, actor, updated.taskId) : null,
      );
    } catch (error) {
      if (!String(error).includes('UNIQUE constraint failed') || attempt === 7) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2 + Math.random() * 6));
    }
  }
  throw new AppError('conflict', 'Could not place the todo');
}

export async function deleteTodo(
  env: Env,
  actor: { id: string; role: 'admin' | 'member' },
  id: string,
): Promise<void> {
  const db = createDb(env.DB);
  await loadOwned(db, actor.id, id);
  await db
    .update(todos)
    .set({ deletedAt: now(), updatedAt: now() })
    .where(and(eq(todos.id, id), eq(todos.ownerId, actor.id)));
}
