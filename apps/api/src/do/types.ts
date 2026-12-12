import type { WsError } from '@collab/shared';

/** Error payload of a `ChannelDO` mutation, optionally carrying a retry hint. */
export type ChannelMutationError = WsError & { retryAfter?: number; details?: unknown };

/** Result of a `ChannelDO` mutation. */
export type ChannelMutationResult<T = unknown> =
  { ok: true; data?: T } | { ok: false; error: ChannelMutationError };

/** Presence of one user, derived from their live sockets. */
export type UserPresence = 'active' | 'idle' | 'offline';

export interface PresenceSnapshotEntry {
  userId: string;
  state: UserPresence;
}
