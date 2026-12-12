import { z } from 'zod';
import { UnixMs } from './schemas/common';
import type { ActivityEventType } from './schemas/activity';

/** Entity kinds the activity feed knows how to resolve and link. */
export const ACTIVITY_ENTITY_TYPES = [
  'project',
  'task',
  'milestone',
  'note',
  'document',
  'calendar_event',
  'channel',
  'invite',
  'user',
  'message',
  'reminder',
] as const;
export type ActivityEntityType = (typeof ACTIVITY_ENTITY_TYPES)[number];
export const ActivityEntityType = z.enum(ACTIVITY_ENTITY_TYPES);

export const ActivityActorDto = z.object({
  id: z.string().min(1),
  name: z.string(),
  avatarUrl: z.string().nullable(),
});
export type ActivityActorDto = z.infer<typeof ActivityActorDto>;

export const ActivityEntityRefDto = z.object({
  type: z.string().min(1),
  id: z.string().min(1),
  title: z.string().optional(),
  url: z.string().optional(),
});
export type ActivityEntityRefDto = z.infer<typeof ActivityEntityRefDto>;

export const ActivityItemDto = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  actor: ActivityActorDto.nullable(),
  entity: ActivityEntityRefDto,
  createdAt: UnixMs,
  summary: z.string().min(1),
});
export type ActivityItemDto = z.infer<typeof ActivityItemDto>;

/** Consecutive same-entity, same-actor events inside this window collapse. */
export const ACTIVITY_GROUP_WINDOW_MS = 10 * 60 * 1000;

const GROUP_VERBS: Record<string, string> = {
  'task.commented': 'commented on',
  'milestone.completed': 'completed',
  'event.cancelled': 'cancelled',
};

const ENTITY_NOUNS: Record<string, string> = {
  project: 'project',
  task: 'task',
  milestone: 'milestone',
  note: 'note',
  document: 'document',
  calendar_event: 'event',
  channel: 'channel',
  invite: 'invite',
  user: 'member',
  message: 'message',
  reminder: 'reminder',
};

export interface ActivitySummaryInput {
  type: ActivityEventType | string;
  actorName?: string | null;
  title?: string | null;
  deleted?: boolean;
}

/**
 * The object phrase used by both the full summary and group summaries.
 * Deleted rows use a generic phrase so a stale title can never leak.
 */
function summaryObject(input: ActivitySummaryInput): string {
  const entityKey = input.type.includes('.')
    ? input.type.slice(0, input.type.indexOf('.'))
    : input.type;
  const noun = ENTITY_NOUNS[entityKey] ?? 'item';
  if (input.deleted) return 'a deleted item';
  if (input.title) return `${noun} '${input.title}'`;
  return `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;
}

/**
 * One sentence describing an activity item. Shared by the API (which stores it
 * in `ActivityItemDto.summary`) and the web app's grouping tests so both agree.
 */
export function renderActivitySummary(input: ActivitySummaryInput): string {
  const who = input.actorName?.trim() ? input.actorName : 'Someone';
  const object = summaryObject(input);

  switch (input.type) {
    case 'project.created':
      return `${who} created ${object}`;
    case 'project.archived':
      return `${who} archived ${object}`;
    case 'project.unarchived':
      return `${who} unarchived ${object}`;
    case 'project.member_added':
      return `${who} added a member to ${object}`;
    case 'project.member_removed':
      return `${who} removed a member from ${object}`;
    case 'milestone.created':
      return `${who} created ${object}`;
    case 'milestone.completed':
      return `${who} completed ${object}`;
    case 'task.created':
      return `${who} created ${object}`;
    case 'task.assigned':
      return `${who} assigned ${object}`;
    case 'task.status_changed':
      return `${who} changed the status of ${object}`;
    case 'task.commented':
      return `${who} commented on ${object}`;
    case 'note.created':
      return `${who} created ${object}`;
    case 'note.updated':
      return `${who} updated ${object}`;
    case 'document.uploaded':
      return `${who} uploaded ${object}`;
    case 'event.created':
      return `${who} created ${object}`;
    case 'event.updated':
      return `${who} updated ${object}`;
    case 'event.cancelled':
      return `${who} cancelled ${object}`;
    case 'channel.created':
      return `${who} created ${object}`;
    case 'invite.created':
      return input.title
        ? `${who} created an invite for ${input.title}`
        : `${who} created an invite`;
    case 'invite.accepted':
      return input.title
        ? `${who} accepted the invite for ${input.title}`
        : `${who} accepted an invite`;
    case 'invite.revoked':
      return input.title
        ? `${who} revoked the invite for ${input.title}`
        : `${who} revoked an invite`;
    case 'user.role_changed':
      return input.title
        ? `${who} changed the role of ${input.title}`
        : `${who} changed a member's role`;
    case 'user.disabled':
      return `${who} disabled ${input.title ?? 'a member'}`;
    case 'user.enabled':
      return `${who} enabled ${input.title ?? 'a member'}`;
    case 'message.mention':
      return `${who} mentioned you in a message`;
    case 'dm.message':
      return `${who} sent you a direct message`;
    case 'reminder.due':
      return 'A reminder is due';
    case 'event.reminder':
      return 'An event reminder is due';
    default:
      return `${who} updated ${object}`;
  }
}

/** Summary for a run of grouped items ("Maria updated 'Roadmap' 4 times"). */
export function renderActivityGroupSummary(items: readonly ActivityItemDto[]): string {
  const [first] = items;
  if (!first) return '';
  if (items.length <= 1) return first.summary;

  const types = new Set(items.map((item) => item.type));
  const verb = types.size === 1 ? (GROUP_VERBS[first.type] ?? 'updated') : 'updated';
  const object = first.entity.title
    ? `'${first.entity.title}'`
    : first.summary.includes('deleted item')
      ? 'a deleted item'
      : 'an item';
  const who = first.actor?.name?.trim() ? first.actor.name : 'Someone';
  return `${who} ${verb} ${object} ${items.length} times`;
}

export interface ActivityGroup {
  id: string;
  items: ActivityItemDto[];
  count: number;
  summary: string;
}

/**
 * Collapses consecutive (newest-first) events for the same actor and entity
 * within `windowMs`. Group order follows the input, so the newest group stays
 * first.
 */
export function groupActivityItems(
  items: readonly ActivityItemDto[],
  windowMs = ACTIVITY_GROUP_WINDOW_MS,
): ActivityGroup[] {
  const buckets: ActivityItemDto[][] = [];

  for (const item of items) {
    const previous = buckets.at(-1)?.at(-1);
    const sameSubject =
      previous !== undefined &&
      previous.actor?.id === item.actor?.id &&
      previous.entity.type === item.entity.type &&
      previous.entity.id === item.entity.id;
    const nearby = previous !== undefined && previous.createdAt - item.createdAt <= windowMs;

    if (sameSubject && nearby) {
      buckets.at(-1)!.push(item);
    } else {
      buckets.push([item]);
    }
  }

  return buckets.map((groupItems) => ({
    id: groupItems[0]!.id,
    items: groupItems,
    count: groupItems.length,
    summary: renderActivityGroupSummary(groupItems),
  }));
}
