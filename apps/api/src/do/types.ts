import type { WsError } from '@collab/shared';

/** Result of a `ChannelDO` mutation. Stubs return `not_implemented` until T042. */
export type ChannelMutationResult = { ok: true; data?: unknown } | { ok: false; error: WsError };

/** Presence of one user, derived from their live sockets. */
export type UserPresence = 'active' | 'idle' | 'offline';

export interface PresenceSnapshotEntry {
  userId: string;
  state: UserPresence;
}
