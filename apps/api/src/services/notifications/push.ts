import type { NotificationDto } from '@collab/shared';
import type { Env } from '../../env';

/** One notification eligible for web push. */
export interface PushCandidate {
  userId: string;
  notification: NotificationDto;
}

/** `Q_PUSH` message body. */
export interface PushJob {
  notificationId: string;
  userId: string;
}

/**
 * Push scheduling seam. T061 replaces the default with the real decision
 * (active-client check) and enqueues `Q_PUSH`; until then delivery is a no-op.
 */
export type PushScheduler = (env: Env, candidate: PushCandidate) => Promise<void>;

/** Injectable seams so the active-client decision is unit-testable. */
export interface PushScheduleDeps {
  hasActiveClient?: (userId: string) => Promise<boolean>;
  enqueue?: (job: PushJob) => Promise<void>;
}

/**
 * `NOTIFICATIONS_AND_EVENTS.md` §5.2: skip when any socket reported activity
 * within the last 60 seconds, otherwise enqueue one `Q_PUSH` job. The consumer
 * fans out to that user’s subscriptions.
 */
export async function schedulePush(
  env: Env,
  candidate: PushCandidate,
  deps: PushScheduleDeps = {},
): Promise<void> {
  const hasActiveClient =
    deps.hasActiveClient ??
    ((userId: string) => env.USER_DO.get(env.USER_DO.idFromName(userId)).hasActiveClient());

  if (await hasActiveClient(candidate.userId)) {
    return;
  }

  const job: PushJob = {
    notificationId: candidate.notification.id,
    userId: candidate.userId,
  };
  const enqueue = deps.enqueue ?? ((message: PushJob) => env.Q_PUSH.send(message));
  await enqueue(job);
}
