import {
  AppError,
  createIdGenerator,
  parseMentionTokens,
  type CommentDto,
  type CommentListDto,
  type MentionToken,
} from '@collab/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../db/client';
import { taskComments, tasks, users } from '../db/schema';
import type { Env } from '../env';
import { canRead, isAdmin } from '../policy';
import { emitActivity, flushActivity } from './activity';

const ids = createIdGenerator();

type Actor = { id: string; role: 'admin' | 'member' };
type TaskRow = typeof tasks.$inferSelect;

async function tableExists(db: Database, name: string): Promise<boolean> {
  const row = await db.get<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name = ${name}`,
  );
  return Boolean(row);
}

async function hasProjectAccess(db: Database, actor: Actor, projectId: string): Promise<boolean> {
  if (isAdmin(actor)) return true;
  const row = await db.get<{ user_id: string }>(
    sql`select user_id from project_members where project_id = ${projectId} and user_id = ${actor.id}`,
  );
  return Boolean(row);
}

async function loadReadableTask(db: Database, actor: Actor, taskId: string): Promise<TaskRow> {
  const task = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), sql`${tasks.deletedAt} is null`))
    .get();
  if (!task) throw new AppError('not_found');
  const access = task.projectId ? await hasProjectAccess(db, actor, task.projectId) : false;
  if (
    !canRead(
      actor,
      {
        kind: 'task',
        projectId: task.projectId,
        visibility: task.visibility,
        createdBy: task.createdBy,
        deletedAt: task.deletedAt,
      },
      access,
    )
  ) {
    throw new AppError('not_found');
  }
  return task;
}

function invalidMentions(tokens: MentionToken[]): never {
  throw new AppError('validation_failed', 'One or more mentions are not allowed', {
    mentions: tokens.map((token) => `<@${token.type}:${token.id}>`),
  });
}

async function validateMentions(db: Database, task: TaskRow, body: string): Promise<string[]> {
  const tokens = parseMentionTokens(body);
  if (tokens.length === 0) return [];
  if (!task.projectId) invalidMentions(tokens);
  const projectId = task.projectId;
  const mentionedUsers: string[] = [];

  for (const token of tokens) {
    if (token.type === 'all') invalidMentions([token]);
    if (token.type === 'user') {
      const row = await db.get<{ id: string }>(
        sql`select u.id from users u
            join project_members pm on pm.user_id = u.id and pm.project_id = ${projectId}
            where u.id = ${token.id} and u.status = 'active'`,
      );
      if (!row) invalidMentions([token]);
      mentionedUsers.push(token.id);
      continue;
    }

    if (token.type === 'task') {
      const row = await db.get<{ id: string }>(
        sql`select id from tasks
            where id = ${token.id} and project_id = ${projectId}
              and visibility = 'public' and deleted_at is null`,
      );
      if (!row) invalidMentions([token]);
      continue;
    }

    if (token.type === 'milestone') {
      const row = await db.get<{ id: string }>(
        sql`select id from milestones
            where id = ${token.id} and project_id = ${projectId} and deleted_at is null`,
      );
      if (!row) invalidMentions([token]);
      continue;
    }

    const table = token.type === 'note' ? 'notes' : 'documents';
    if (!(await tableExists(db, table))) invalidMentions([token]);
    const row = await db.get<{ id: string }>(
      sql`select id from ${sql.raw(table)}
          where id = ${token.id} and project_id = ${projectId}
            and visibility = 'public' and deleted_at is null`,
    );
    if (!row) invalidMentions([token]);
  }

  return [...new Set(mentionedUsers)];
}

type CommentWithAuthor = typeof taskComments.$inferSelect & {
  authorName: string;
  authorAvatarUrl: string | null;
};

function toDto(comment: CommentWithAuthor): CommentDto {
  return {
    id: comment.id,
    taskId: comment.taskId,
    author: {
      id: comment.authorId,
      name: comment.authorName,
      avatarUrl: comment.authorAvatarUrl,
    },
    body: comment.body,
    createdAt: comment.createdAt,
    editedAt: comment.editedAt,
  };
}

export async function listComments(
  env: Env,
  actor: Actor,
  taskId: string,
  cursor: string | undefined,
  limit: number,
): Promise<CommentListDto> {
  const db = createDb(env.DB);
  await loadReadableTask(db, actor, taskId);
  const conditions = [
    eq(taskComments.taskId, taskId),
    sql`${taskComments.deletedAt} is null`,
    ...(cursor ? [sql`${taskComments.id} > ${cursor}`] : []),
  ];
  const rows = await db
    .select({
      comment: taskComments,
      authorName: users.name,
      authorAvatarUrl: users.avatarUrl,
    })
    .from(taskComments)
    .innerJoin(users, eq(users.id, taskComments.authorId))
    .where(and(...conditions))
    .orderBy(asc(taskComments.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  return {
    items: page.map((row) =>
      toDto({ ...row.comment, authorName: row.authorName, authorAvatarUrl: row.authorAvatarUrl }),
    ),
    nextCursor: rows.length > limit ? (page[page.length - 1]?.comment.id ?? null) : null,
  };
}

export async function createComment(
  env: Env,
  ctx: unknown,
  actor: Actor,
  taskId: string,
  body: string,
): Promise<CommentDto> {
  const db = createDb(env.DB);
  const task = await loadReadableTask(db, actor, taskId);
  if (task.visibility !== 'public' || !task.projectId) {
    throw new AppError('validation_failed', 'Comments are only supported on public project tasks');
  }
  const mentions = await validateMentions(db, task, body);

  const now = Date.now();
  const comment = {
    id: ids.ulid(),
    taskId,
    authorId: actor.id,
    body,
    createdAt: now,
    editedAt: null,
    deletedAt: null,
  };
  const activity = emitActivity(env, ctx, {
    type: 'task.commented',
    actorId: actor.id,
    projectId: task.projectId,
    entityType: 'comment',
    entityId: comment.id,
    payload: {
      commentId: comment.id,
      ...(mentions.length > 0 ? { mentions } : {}),
    },
  });
  await db.batch([db.insert(taskComments).values(comment), activity.insert] as [
    BatchItem<'sqlite'>,
    ...BatchItem<'sqlite'>[],
  ]);
  await flushActivity(env, ctx, [activity.id]);

  const author = await db
    .select({ name: users.name, avatarUrl: users.avatarUrl })
    .from(users)
    .where(eq(users.id, actor.id))
    .get();
  return toDto({
    ...comment,
    authorName: author?.name ?? '',
    authorAvatarUrl: author?.avatarUrl ?? null,
  });
}

async function loadComment(db: Database, actor: Actor, id: string, taskId?: string) {
  const comment = await db
    .select()
    .from(taskComments)
    .where(and(eq(taskComments.id, id), sql`${taskComments.deletedAt} is null`))
    .get();
  if (!comment) throw new AppError('not_found');
  if (taskId && comment.taskId !== taskId) throw new AppError('not_found');
  const task = await loadReadableTask(db, actor, comment.taskId);
  return { comment, task };
}

export async function updateComment(
  env: Env,
  actor: Actor,
  id: string,
  body: string,
): Promise<CommentDto> {
  const db = createDb(env.DB);
  const { comment, task } = await loadComment(db, actor, id);
  if (comment.authorId !== actor.id) throw new AppError('forbidden');
  await validateMentions(db, task, body);
  const updated = await db
    .update(taskComments)
    .set({ body, editedAt: Date.now() })
    .where(eq(taskComments.id, id))
    .returning()
    .get();
  const author = await db
    .select({ name: users.name, avatarUrl: users.avatarUrl })
    .from(users)
    .where(eq(users.id, comment.authorId))
    .get();
  return toDto({
    ...updated,
    authorName: author?.name ?? '',
    authorAvatarUrl: author?.avatarUrl ?? null,
  });
}

export async function deleteComment(env: Env, actor: Actor, id: string): Promise<void> {
  const db = createDb(env.DB);
  const { comment, task } = await loadComment(db, actor, id);
  const allowed =
    comment.authorId === actor.id ||
    (isAdmin(actor) &&
      (task.projectId === null || (await hasProjectAccess(db, actor, task.projectId))));
  if (!allowed) throw new AppError('forbidden');
  await db.update(taskComments).set({ deletedAt: Date.now() }).where(eq(taskComments.id, id)).run();
}
