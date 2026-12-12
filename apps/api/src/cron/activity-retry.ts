import { createDb } from '../db/client';
import { pendingActivityIds } from '../services/activity';
import type { Env } from '../env';

const FIVE_MINUTES = 5 * 60 * 1000;
const RETRY_CAP = 100;

/** Re-enqueues activity events that no consumer has processed after 5 minutes. */
export async function retryUnprocessedActivity(env: Env): Promise<number> {
  const ids = await pendingActivityIds(createDb(env.DB), Date.now() - FIVE_MINUTES, RETRY_CAP);
  if (ids.length === 0) {
    return 0;
  }
  await env.Q_EVENTS.sendBatch(ids.map((id) => ({ body: { activityEventId: id } })));
  return ids.length;
}
