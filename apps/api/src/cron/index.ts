import type { Env } from '../env';
import { purgeExpiredActivity } from './activity-retention';
import { retryUnprocessedActivity } from './activity-retry';
import { pruneDisabledPushSubscriptions } from '../lib/push/subscriptions';
import { purgeExpiredNotifications } from './notifications-retention';
import { escalateCriticalNotifications } from './escalation';
import { dispatchEventReminders } from './eventReminders';
import { deleteOrphanFiles } from './orphan-files';
import { sweepExpiredPolls } from './polls';
import { reconcileChannels } from './reconcile-channels';
import { dispatchDueReminders } from './reminders';

export type CronHandler = (
  controller: ScheduledController,
  env: Env,
  ctx: ExecutionContext,
  /** Overridable only by the dev-only `/__test/cron` trigger. */
  now?: number,
) => Promise<void>;

/**
 * Cron registry keyed by the cron expression. Later tasks register handlers
 * here; unregistered schedules do nothing.
 */
export const cronHandlers: Record<string, CronHandler> = {
  // Critical email escalation (`docs/NOTIFICATIONS_AND_EVENTS.md` §6.3).
  '* * * * *': async (_controller, env, _ctx, now) => {
    await escalateCriticalNotifications(env, now);
    await dispatchEventReminders(env, now);
    await dispatchDueReminders(env, now);
    await sweepExpiredPolls(env);
  },
  '0 * * * *': async (_controller, env) => {
    await retryUnprocessedActivity(env);
    await deleteOrphanFiles(env);
    await pruneDisabledPushSubscriptions(env);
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
