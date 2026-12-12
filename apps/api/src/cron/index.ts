import type { Env } from '../env';

export type CronHandler = (
  controller: ScheduledController,
  env: Env,
  ctx: ExecutionContext,
) => Promise<void>;

/**
 * Cron registry keyed by the cron expression. Later tasks register handlers
 * here; unregistered schedules do nothing.
 */
export const cronHandlers: Record<string, CronHandler> = {};
