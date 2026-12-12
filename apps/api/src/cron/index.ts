import type { Env } from '../env';
import { retryUnprocessedActivity } from './activity-retry';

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
};
