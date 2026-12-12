import type { ChannelKind } from '@collab/shared';
import type { Actor } from './project';

/** The channel fields access decisions depend on. */
export interface ChannelAccessShape {
  kind: ChannelKind;
  name: string | null;
  createdBy: string;
}

/**
 * Channel read rule (`DATA_MODEL.md` §9): membership is the only grant.
 * Admins have no implicit access to DMs or channels they have not joined.
 */
export function canReadChannel(_actor: Actor, isChannelMember: boolean): boolean {
  return isChannelMember;
}

/**
 * Creator or admin may rename, change the topic, archive, unarchive or delete
 * a channel. DMs and `#general` are never manageable (`§7` matrix).
 */
export function canManageChannel(actor: Actor, channel: ChannelAccessShape): boolean {
  if (channel.kind === 'dm') return false;
  if (isProtectedGeneralChannel(channel)) return false;
  return actor.role === 'admin' || channel.createdBy === actor.id;
}

/** `#general` is created by the system and cannot be renamed, archived or deleted. */
export function isProtectedGeneralChannel(
  channel: Pick<ChannelAccessShape, 'kind' | 'name'>,
): boolean {
  return channel.kind !== 'dm' && channel.name?.trim().toLowerCase() === 'general';
}

/** Only workspace channels can be joined or left. */
export function canJoinOrLeaveChannel(channel: Pick<ChannelAccessShape, 'kind'>): boolean {
  return channel.kind === 'workspace';
}

/** The fields a message permission decision depends on. */
export interface MessageAccessShape {
  authorId: string | null;
  deletedAt: number | null;
}

/** Edits are author-only (`AUTH_AND_PERMISSIONS.md` §7). */
export function canEditMessage(actor: Pick<Actor, 'id'>, message: MessageAccessShape): boolean {
  return message.deletedAt === null && message.authorId === actor.id;
}

/**
 * The author may delete their own message. Admins may delete any message in a
 * non-DM channel; DMs stay participant-only (ASSUMPTION O15).
 */
export function canModerateMessage(
  actor: Actor,
  message: MessageAccessShape,
  channel: Pick<ChannelAccessShape, 'kind'>,
): boolean {
  if (message.authorId === actor.id) return true;
  return actor.role === 'admin' && channel.kind !== 'dm';
}
