import { and, eq, isNull, sql } from 'drizzle-orm';
import { createDb } from '../db/client';
import { files } from '../db/schema';
import type { Env } from '../env';

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_LIMIT = 500;

/**
 * Hourly orphan sweep: files with no document and no message attachment that
 * are older than 24 hours are removed from R2 and soft-deleted in D1.
 * Idempotent; a failed R2 delete leaves the row for the next run.
 */
export async function deleteOrphanFiles(env: Env, now = Date.now()): Promise<number> {
  const db = createDb(env.DB);
  const cutoff = now - DAY_MS;

  const attachmentsExist = await db.get<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name = 'message_attachments'`,
  );

  const rows = attachmentsExist
    ? await db.all<{ id: string; r2_key: string }>(
        sql`select f.id, f.r2_key
            from files f
            where f.deleted_at is null
              and f.created_at < ${cutoff}
              and not exists (
                select 1 from documents d where d.file_id = f.id and d.deleted_at is null
              )
              and not exists (
                select 1 from message_attachments a where a.file_id = f.id
              )
            limit ${BATCH_LIMIT}`,
      )
    : await db.all<{ id: string; r2_key: string }>(
        sql`select f.id, f.r2_key
            from files f
            where f.deleted_at is null
              and f.created_at < ${cutoff}
              and not exists (
                select 1 from documents d where d.file_id = f.id and d.deleted_at is null
              )
            limit ${BATCH_LIMIT}`,
      );

  let deleted = 0;
  for (const row of rows) {
    try {
      await env.FILES.delete(row.r2_key);
    } catch {
      continue;
    }
    await db
      .update(files)
      .set({ deletedAt: now })
      .where(and(eq(files.id, row.id), isNull(files.deletedAt)))
      .run();
    deleted += 1;
  }
  return deleted;
}
