import { AppError, type AdminUpdateUserInput, type AdminUserDto } from '@collab/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { users } from '../db/schema';
import type { Env } from '../env';
import { notifyDisconnectAll, revokeAllForUser } from './sessions';

function toDto(row: typeof users.$inferSelect): AdminUserDto {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.status,
    lastLoginAt: row.lastLoginAt,
  };
}

export async function listAdminUsers(db: Database): Promise<AdminUserDto[]> {
  const rows = await db.select().from(users).orderBy(users.createdAt);
  return rows.map(toDto);
}

/**
 * Applies a role/status change with the last-admin guard enforced in the same
 * UPDATE, so two concurrent demotions cannot both pass the check.
 */
export async function updateAdminUser(
  db: Database,
  env: Env,
  targetId: string,
  input: AdminUpdateUserInput,
): Promise<AdminUserDto> {
  const target = await db.select().from(users).where(eq(users.id, targetId)).get();
  if (!target) {
    throw new AppError('not_found');
  }

  const role = input.role ?? target.role;
  const status = input.status ?? target.status;
  if (role === target.role && status === target.status) {
    return toDto(target);
  }

  const now = Date.now();
  const patch: Partial<typeof users.$inferInsert> = { role, status, updatedAt: now };
  if (status === 'disabled' && target.status !== 'disabled') {
    patch.disabledAt = now;
  }
  if (status === 'active' && target.status === 'disabled') {
    patch.disabledAt = null;
  }

  // Guard: if the target is an active admin and we are removing that (role or
  // status), at least one other active admin must remain. The subquery runs in
  // the same statement as the UPDATE.
  const result = await db
    .update(users)
    .set(patch)
    .where(
      and(
        eq(users.id, targetId),
        sql`(
          users.role <> 'admin'
          OR users.status <> 'active'
          OR (SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active' AND id <> ${targetId}) > 0
        )`,
      ),
    )
    .returning({ id: users.id })
    .all();

  if (result.length === 0) {
    throw new AppError('last_admin');
  }

  if (status === 'disabled' && target.status !== 'disabled') {
    await revokeAllForUser(db, targetId);
    await notifyDisconnectAll(env, { userId: targetId });
    // TODO(T055): disable push subscriptions once the table exists.
  }

  // TODO(T019): emit user.role_changed / user.disabled / user.enabled events.

  const updated = await db.select().from(users).where(eq(users.id, targetId)).get();
  if (!updated) {
    throw new AppError('not_found');
  }
  return toDto(updated);
}
