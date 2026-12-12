import { z } from 'zod';
import { Ulid } from '../ids';
import { UnixMs } from './common';

/**
 * Notification types from `docs/NOTIFICATIONS_AND_EVENTS.md` §4. Every type in
 * this list is addressable by a recipient rule in the API pipeline.
 */
export const NOTIFICATION_TYPES = [
  'mention',
  'dm',
  'task.assigned',
  'task.commented',
  'task.status_changed',
  'milestone.completed',
  'project.member_added',
  'event.invited',
  'event.updated',
  'event.cancelled',
  'event.reminder',
  'reminder.due',
  'invite.accepted',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
export const NotificationType = z.enum(NOTIFICATION_TYPES);

/** One row of the §4 default-preference table. */
export interface NotificationPreferenceDefaults {
  inApp: boolean;
  push: boolean;
  email: boolean;
  /** Eligible for email escalation (§6). */
  critical: boolean;
}

/**
 * Effective defaults when `notification_preferences` has no row. Only critical
 * types default email on; the UI hides the email toggle for the others.
 */
export const defaultPrefs: Record<NotificationType, NotificationPreferenceDefaults> = {
  mention: { inApp: true, push: true, email: true, critical: true },
  dm: { inApp: true, push: true, email: false, critical: false },
  'task.assigned': { inApp: true, push: true, email: false, critical: false },
  'task.commented': { inApp: true, push: false, email: false, critical: false },
  'task.status_changed': { inApp: true, push: false, email: false, critical: false },
  'milestone.completed': { inApp: true, push: false, email: false, critical: false },
  'project.member_added': { inApp: true, push: true, email: false, critical: false },
  'event.invited': { inApp: true, push: true, email: false, critical: false },
  'event.updated': { inApp: true, push: true, email: false, critical: false },
  'event.cancelled': { inApp: true, push: true, email: false, critical: false },
  'event.reminder': { inApp: true, push: true, email: true, critical: true },
  'reminder.due': { inApp: true, push: true, email: true, critical: true },
  'invite.accepted': { inApp: true, push: true, email: false, critical: false },
};

/** Types whose project mute is ignored (`NOTIFICATIONS_AND_EVENTS.md` §4). */
export const MUTE_EXEMPT_NOTIFICATION_TYPES: readonly NotificationType[] = [
  'mention',
  'dm',
  'event.reminder',
  'reminder.due',
];

export function isMutedProjectExempt(type: NotificationType): boolean {
  return MUTE_EXEMPT_NOTIFICATION_TYPES.includes(type);
}

/** A notification addressed to one user. */
export const NotificationDto = z.object({
  id: Ulid,
  type: NotificationType,
  critical: z.boolean(),
  projectId: Ulid.nullable(),
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  actorId: Ulid.nullable(),
  title: z.string(),
  body: z.string(),
  /** In-app deep-link path, never an absolute URL (§10). */
  url: z.string().min(1),
  createdAt: UnixMs,
  readAt: UnixMs.nullable(),
  acknowledgedAt: UnixMs.nullable(),
});
export type NotificationDto = z.infer<typeof NotificationDto>;

/** One type with its effective preference values. */
export const NotificationPreferenceDto = z.object({
  type: NotificationType,
  inApp: z.boolean(),
  push: z.boolean(),
  email: z.boolean(),
  critical: z.boolean(),
});
export type NotificationPreferenceDto = z.infer<typeof NotificationPreferenceDto>;

/** `GET /notification-preferences`: every type, defaults filled in. */
export const NotificationPreferencesDto = z.object({
  items: z.array(NotificationPreferenceDto),
  mutedProjectIds: z.array(Ulid),
});
export type NotificationPreferencesDto = z.infer<typeof NotificationPreferencesDto>;

/** `PUT /notification-preferences` body. Unknown types fail validation (422). */
export const UpdateNotificationPreferencesInput = z.object({
  items: z
    .array(
      z.object({
        type: NotificationType,
        inApp: z.boolean(),
        push: z.boolean(),
        email: z.boolean(),
      }),
    )
    .max(NOTIFICATION_TYPES.length),
});
export type UpdateNotificationPreferencesInput = z.infer<typeof UpdateNotificationPreferencesInput>;

/** `GET /notifications` query. */
export const NotificationListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: Ulid.optional(),
  unread: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
export type NotificationListQuery = z.infer<typeof NotificationListQuery>;

export const NotificationUnreadCountDto = z.object({ count: z.number().int().nonnegative() });
export type NotificationUnreadCountDto = z.infer<typeof NotificationUnreadCountDto>;
