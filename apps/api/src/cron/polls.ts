import { and, eq, inArray, isNull, lte } from 'drizzle-orm';
import { createDb } from '../db/client';
import { messages, polls } from '../db/schema';
import { channelStub } from '../do/proxy';
import type { Env } from '../env';

/**
 * Per-minute poll sweep (`docs/REALTIME_CHAT.md` §7). Marks every poll whose
 * `closes_at` has passed as closed and broadcasts `poll.updated`, so clients
 * see the close without waiting for a read. Closing is idempotent: the update
 * only touches rows that are still open.
 */
export async function sweepExpiredPolls(env: Env, now = Date.now()): Promise<number> {
  const db = createDb(env.DB);
  const closed = await db
    .update(polls)
    .set({ closedAt: now })
    .where(and(isNull(polls.closedAt), lte(polls.closesAt, now)))
    .returning({ id: polls.id });

  if (closed.length === 0) return 0;

  const rows = await db
    .select({ id: polls.id, channelId: messages.channelId })
    .from(polls)
    .innerJoin(messages, eq(messages.id, polls.messageId))
    .where(
      inArray(
        polls.id,
        closed.map((poll) => poll.id),
      ),
    );

  await Promise.allSettled(rows.map((row) => channelStub(env, row.channelId).publishPoll(row.id)));
  return rows.length;
}
