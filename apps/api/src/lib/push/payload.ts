import type { NotificationDto } from '@collab/shared';

/** Payload delivered to the service worker (`NOTIFICATIONS_AND_EVENTS.md` §5.2). */
export interface PushMessagePayload {
  v: 1;
  id: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  type: string;
  /**
   * Shows the banner even when a focused window is open. Only test pushes set
   * this: a test the user cannot see is indistinguishable from a broken setup.
   */
  force?: boolean;
}

/** Body limit from the spec; the full message body never leaves D1. */
export const PUSH_BODY_MAX_CHARS = 120;

/** Truncates by Unicode code point so a surrogate pair is never split. */
export function truncatePushBody(body: string, max = PUSH_BODY_MAX_CHARS): string {
  const characters = Array.from(body);
  return characters.length <= max ? body : characters.slice(0, max).join('');
}

/**
 * Builds the small push payload. `tag` groups notifications for the same
 * entity so an updated notification replaces the previous system banner.
 */
export function buildPushPayload(
  notification: Pick<NotificationDto, 'id' | 'type' | 'title' | 'body' | 'url' | 'entityId'>,
): PushMessagePayload {
  return {
    v: 1,
    id: notification.id,
    title: notification.title,
    body: truncatePushBody(notification.body),
    url: notification.url,
    tag: `${notification.type}:${notification.entityId}`,
    type: notification.type,
  };
}

/** Test notifications reuse the payload shape but have no `notifications` row. */
export function buildTestPushPayload(id: string): PushMessagePayload {
  return {
    v: 1,
    id,
    title: 'Test notification',
    body: 'Push notifications are working.',
    url: '/',
    tag: `test:${id}`,
    type: 'test',
    force: true,
  };
}
