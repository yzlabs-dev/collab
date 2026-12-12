import { z } from 'zod';
import { UnixMs } from './common';

export const ACTIVITY_EVENT_TYPES = [
  'project.created',
  'project.archived',
  'project.unarchived',
  'project.member_added',
  'project.member_removed',
  'milestone.created',
  'milestone.completed',
  'task.created',
  'task.assigned',
  'task.status_changed',
  'task.commented',
  'note.created',
  'note.updated',
  'document.uploaded',
  'event.created',
  'event.updated',
  'event.cancelled',
  'channel.created',
  'invite.created',
  'invite.accepted',
  'invite.revoked',
  'user.role_changed',
  'user.disabled',
  'user.enabled',
  'message.mention',
  'dm.message',
  'reminder.due',
  'event.reminder',
] as const;
export type ActivityEventType = (typeof ACTIVITY_EVENT_TYPES)[number];
export const ActivityEventType = z.enum(ACTIVITY_EVENT_TYPES);

export const ActivityAudience = z.enum(['project', 'user', 'admins']);
export type ActivityAudience = z.infer<typeof ActivityAudience>;

const empty = z.object({}).strict();

export const ACTIVITY_PAYLOAD_SCHEMAS = {
  'project.created': z.object({ name: z.string().min(1).max(200) }).strict(),
  'project.archived': empty,
  'project.unarchived': empty,
  'project.member_added': z.object({ userId: z.string().min(1) }).strict(),
  'project.member_removed': z.object({ userId: z.string().min(1) }).strict(),
  'milestone.created': z.object({ title: z.string().min(1).max(500) }).strict(),
  'milestone.completed': z.object({ title: z.string().min(1).max(500) }).strict(),
  'task.created': z
    .object({ title: z.string().min(1).max(500), assigneeId: z.string().min(1).optional() })
    .strict(),
  'task.assigned': z.object({ assigneeId: z.string().min(1) }).strict(),
  'task.status_changed': z.object({ from: z.string(), to: z.string() }).strict(),
  'task.commented': z
    .object({
      commentId: z.string().min(1),
      mentions: z.array(z.string().min(1)).optional(),
    })
    .strict(),
  'note.created': z.object({ title: z.string().min(1).max(500) }).strict(),
  'note.updated': z.object({ title: z.string().min(1).max(500) }).strict(),
  'document.uploaded': z.object({ name: z.string().min(1).max(500) }).strict(),
  'event.created': z
    .object({
      title: z.string().min(1).max(500),
      startsAt: UnixMs,
      attendeeIds: z.array(z.string().min(1)).max(50).optional(),
    })
    .strict(),
  'event.updated': z
    .object({
      title: z.string().min(1).max(500),
      startsAt: UnixMs,
      attendeeIds: z.array(z.string().min(1)).max(50).optional(),
      addedAttendeeIds: z.array(z.string().min(1)).max(50).optional(),
    })
    .strict(),
  'event.cancelled': z
    .object({
      title: z.string().min(1).max(500),
      startsAt: UnixMs,
      attendeeIds: z.array(z.string().min(1)).max(50).optional(),
    })
    .strict(),
  'channel.created': z.object({ name: z.string().min(1).max(200) }).strict(),
  'invite.created': z.object({ email: z.string().max(320) }).strict(),
  'invite.accepted': z.object({ email: z.string().max(320) }).strict(),
  'invite.revoked': z.object({ email: z.string().max(320) }).strict(),
  'user.role_changed': empty,
  'user.disabled': empty,
  'user.enabled': empty,
  'message.mention': z
    .object({ channelId: z.string().min(1), messageId: z.string().min(1) })
    .strict(),
  'dm.message': z.object({ channelId: z.string().min(1), messageId: z.string().min(1) }).strict(),
  'reminder.due': empty,
  'event.reminder': z
    .object({
      offsetMinutes: z.number().int().nonnegative(),
      startsAt: UnixMs.optional(),
    })
    .strict(),
} satisfies Record<ActivityEventType, z.ZodTypeAny>;

/** Payload keys each type may carry. Used by the project-audience guard. */
export const ACTIVITY_PAYLOAD_KEYS: Record<ActivityEventType, readonly string[]> =
  Object.fromEntries(
    ACTIVITY_EVENT_TYPES.map((type) => [
      type,
      Object.keys((ACTIVITY_PAYLOAD_SCHEMAS[type] as z.ZodObject<z.ZodRawShape>).shape),
    ]),
  ) as unknown as Record<ActivityEventType, readonly string[]>;

/** Audience each catalog entry is allowed to use. */
export const ACTIVITY_AUDIENCE_BY_TYPE: Record<ActivityEventType, readonly ActivityAudience[]> = {
  'project.created': ['project'],
  'project.archived': ['project'],
  'project.unarchived': ['project'],
  'project.member_added': ['project'],
  'project.member_removed': ['project'],
  'milestone.created': ['project'],
  'milestone.completed': ['project'],
  'task.created': ['project'],
  'task.assigned': ['project'],
  'task.status_changed': ['project'],
  'task.commented': ['project'],
  'note.created': ['project'],
  'note.updated': ['project'],
  'document.uploaded': ['project'],
  'event.created': ['project'],
  'event.updated': ['project'],
  'event.cancelled': ['project'],
  'channel.created': ['project'],
  'invite.created': ['admins'],
  'invite.accepted': ['admins'],
  'invite.revoked': ['admins'],
  'user.role_changed': ['admins'],
  'user.disabled': ['admins'],
  'user.enabled': ['admins'],
  'message.mention': ['user'],
  'dm.message': ['user'],
  'reminder.due': ['user'],
  'event.reminder': ['user'],
};

export const ActivityEventDto = z.object({
  id: z.string().min(1),
  type: ActivityEventType,
  actorId: z.string().nullable(),
  projectId: z.string().nullable(),
  entityType: z.string(),
  entityId: z.string(),
  audience: ActivityAudience,
  audienceUserId: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
  createdAt: UnixMs,
  processedAt: UnixMs.nullable(),
});
export type ActivityEventDto = z.infer<typeof ActivityEventDto>;
