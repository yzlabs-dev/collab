import type { NotificationDto } from '@collab/shared';
import type { Env } from '../../env';

/** One notification eligible for web push. */
export interface PushCandidate {
  userId: string;
  notification: NotificationDto;
}

/**
 * Push scheduling seam. T061 replaces the default with the real decision
 * (active-client check) and enqueues `Q_PUSH`; until then delivery is a no-op.
 */
export type PushScheduler = (env: Env, candidate: PushCandidate) => Promise<void>;

export const schedulePush: PushScheduler = async () => {};
