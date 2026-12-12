import type { BatchItem } from 'drizzle-orm/batch';
import type { Database } from './client';

/**
 * Runs statements atomically in one D1 batch.
 *
 * D1 has no interactive transactions through the Worker binding, so every
 * multi-statement write must go through `db.batch([...])` (or this helper)
 * instead of read-modify-write sequences across requests.
 */
export function batch(db: Database, statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]) {
  return db.batch(statements);
}
