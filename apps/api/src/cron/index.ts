import type { Env } from '../env';
import { retryUnprocessedActivity } from './activity-retry';
import { reconcileChannels } from './reconcile-channels';

export type CronHandler = (
  controller: ScheduledController,
  env: Env,
  ctx: ExecutionContext,
) => Promise<void>;

/**
 * Cron registry keyed by the cron expression. Later tasks register handlers
 * here; unregistered schedules do nothing.
 */
export const cronHandlers: Record<string, CronHandler> = {
  '0 * * * *': async (_controller, env) => {
    await retryUnprocessedActivity(env);
  },
  // Daily channel membership reconciliation (`docs/REALTIME_CHAT.md` §8).
  '0 3 * * *': async (_controller, env) => {
    await reconcileChannels(env);
  },
};
