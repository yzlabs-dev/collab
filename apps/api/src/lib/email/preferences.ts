import { defaultPrefs, type NotificationType } from '@collab/shared';

/**
 * Effective `email` preference for a notification type
 * (`NOTIFICATIONS_AND_EVENTS.md` §6). Absent rows fall back to the shared
 * defaults; unknown types never receive email.
 */
export function isEmailPreferenceOn(
  type: string,
  preference: { email: boolean } | undefined,
): boolean {
  if (preference) return preference.email;
  return defaultPrefs[type as NotificationType]?.email ?? false;
}
