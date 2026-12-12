import { sql, type SQL } from 'drizzle-orm';

/** Canonical project-access predicate from DATA_MODEL §9. */
export function projectAccessSql(actorId: string, admin: boolean, projectColumn: SQL): SQL {
  if (admin) return sql`1 = 1`;
  return sql`exists (
    select 1 from project_members pm
    where pm.project_id = ${projectColumn} and pm.user_id = ${actorId}
  )`;
}

export interface ScopedColumns {
  projectId: SQL;
  visibility: SQL;
  createdBy: SQL;
  deletedAt: SQL;
}

/**
 * Canonical scoped-item read predicate. Exact shape from DATA_MODEL §9 so list
 * and search queries cannot drift from `canRead`.
 */
export function scopedReadSql(actorId: string, admin: boolean, columns: ScopedColumns): SQL {
  return sql`(
    ${columns.deletedAt} is null and (
      (${columns.projectId} is null and ${columns.createdBy} = ${actorId})
      or (
        ${columns.projectId} is not null
        and ${projectAccessSql(actorId, admin, columns.projectId)}
        and (${columns.visibility} = 'public' or ${columns.createdBy} = ${actorId})
      )
    )
  )`;
}
