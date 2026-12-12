import type { PresenceState } from '@collab/shared';
import { SvelteMap } from 'svelte/reactivity';
import { ws, type WsClient } from '$lib/ws/client';

/**
 * Presence snapshot from `ready` plus live `presence.updated` frames. Presence
 * is ephemeral; absence means offline. T049 renders richer presence UI.
 */
export class PresenceStore {
  states = new SvelteMap<string, PresenceState>();

  constructor(client: WsClient = ws) {
    client.on('ready', (frame) => {
      this.states.clear();
      for (const entry of frame.presence) this.states.set(entry.userId, entry.state);
    });
    client.on('presence.updated', ({ userId, state }) => {
      this.states.set(userId, state);
    });
  }

  get(userId: string): PresenceState {
    return this.states.get(userId) ?? 'offline';
  }

  set(userId: string, state: PresenceState): void {
    this.states.set(userId, state);
  }

  reset(): void {
    this.states.clear();
  }
}

export const presence = new PresenceStore();
