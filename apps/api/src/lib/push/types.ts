/** Delivery result classes from `NOTIFICATIONS_AND_EVENTS.md` §5.2. */
export type PushResultClass = 'success' | 'disable' | 'retry' | 'failure';

/** One device subscription; keys are send-only and never logged. */
export interface PushSubscriptionTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSendResult {
  status: number;
}

/** Sender seam; tests inject {@link FakePushGateway}. */
export interface PushGateway {
  send(target: PushSubscriptionTarget, payload: string): Promise<PushSendResult>;
}

/**
 * Classifies a push-service response:
 * - 2xx → delivered
 * - 404/410 → the subscription is gone; disable it
 * - 429/5xx → transient; retry the queue message with backoff
 * - any other status → permanent per-subscription failure
 */
export function classifyPushResult(status: number): PushResultClass {
  if (status >= 200 && status < 300) {
    return 'success';
  }
  if (status === 404 || status === 410) {
    return 'disable';
  }
  if (status === 429 || status >= 500) {
    return 'retry';
  }
  return 'failure';
}
