import { eq } from 'drizzle-orm';
import { createIdGenerator } from '@collab/shared';
import type { Database } from '../../src/db/client';
import { users, type UserRow } from '../../src/db/schema';
import { normalizeEmail } from '../../src/lib/email';

const ids = createIdGenerator();

export interface MakeUserOptions {
  email?: string;
  name?: string;
  role?: 'admin' | 'member';
  status?: 'active' | 'disabled';
  timezone?: string;
  createdAt?: number;
  lastLoginAt?: number;
}

/** Inserts a user through the normalizer and returns the stored row. */
export async function makeUser(db: Database, options: MakeUserOptions = {}): Promise<UserRow> {
  const id = ids.ulid();
  const now = options.createdAt ?? Date.now();
  const email = normalizeEmail(options.email ?? `user-${id.toLowerCase()}@example.com`);

  await db
    .insert(users)
    .values({
      id,
      email,
      name: options.name ?? 'Test User',
      role: options.role ?? 'member',
      status: options.status ?? 'active',
      timezone: options.timezone ?? 'UTC',
      createdAt: now,
      updatedAt: now,
      lastLoginAt: options.lastLoginAt ?? null,
    })
    .run();

  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!row) {
    throw new Error(`makeUser failed to read back ${id}`);
  }
  return row;
}
