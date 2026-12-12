import type { PresenceState } from '@collab/shared';

/** Human label for a presence state; never color alone in the UI. */
export function presenceLabel(state: PresenceState): 'Online' | 'Away' | 'Offline' {
  if (state === 'active') return 'Online';
  if (state === 'idle') return 'Away';
  return 'Offline';
}
