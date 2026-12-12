import type { Env } from '../env';
import { purgeExpiredActivity } from './activity-retention';
import { retryUnprocessedActivity } from './activity-retry';
import { purgeExpiredNotifications } from './notifications-retention';
import { deleteOrphanFiles } from './orphan-files';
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
    await deleteOrphanFiles(env);
  },
  // Daily channel membership reconciliation (`docs/REALTIME_CHAT.md` §8).
  '0 3 * * *': async (_controller, env) => {
    await reconcileChannels(env);
  },
  // Daily activity-event and notification retention
  // (`docs/NOTIFICATIONS_AND_EVENTS.md` §9; 180-day notification window).
  '30 3 * * *': async (_controller, env) => {
    await purgeExpiredActivity(env);
    await purgeExpiredNotifications(env);
  },
};
