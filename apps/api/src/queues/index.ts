import type { Env } from '../env';
import { emailQueueHandler } from './email';
import { eventsQueueHandler } from './events';
import { pushQueueHandler } from './push';

export type QueueHandler = (batch: MessageBatch, env: Env, ctx: ExecutionContext) => Promise<void>;

/**
 * Queue consumer registry keyed by queue name. Later tasks register handlers
 * here; unknown queues are acknowledged without work.
 */
export const queueHandlers: Record<string, QueueHandler> = {
  'collab-events': eventsQueueHandler,
  'collab-email': emailQueueHandler,
  'collab-push': pushQueueHandler,
};
