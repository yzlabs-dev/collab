import type { ChannelDto } from '@collab/shared';
import { chatApi } from '$lib/features/chat/api';
import { ws, type WsClient } from '$lib/ws/client';
import { SvelteMap } from 'svelte/reactivity';

interface ReadSocket {
  on: WsClient['on'];
  send: WsClient['send'];
}

interface ReadApi {
  markChannelRead: typeof chatApi.markChannelRead;
}

/**
 * Read pointers (`docs/REALTIME_CHAT.md` §5). Hydrated from `ChannelDto`
 * members, then kept live by `read.updated`; used for the unread divider and
 * "Seen by" avatars. Receipts are only rendered in DMs and small channels.
 */
export class ReadStore {
  /** channelId → userId → last read message id. */
  readonly pointers = new SvelteMap<string, SvelteMap<string, string | null>>();
  #client: ReadSocket;
  #api: ReadApi;

  constructor(client: ReadSocket = ws, api: ReadApi = chatApi) {
    this.#client = client;
    this.#api = api;
    client.on('read.updated', ({ channelId, userId, messageId }) => {
      this.setPointer(channelId, userId, messageId);
    });
    client.on('channel.removed', ({ channelId }) => {
      this.pointers.delete(channelId);
    });
  }

  /** Seeds every member's pointer when a conversation opens. */
  hydrate(channel: ChannelDto): void {
    let pointers = this.pointers.get(channel.id);
    if (!pointers) {
      pointers = new SvelteMap();
      this.pointers.set(channel.id, pointers);
    }
    for (const member of channel.members) {
      pointers.set(member.userId, member.lastReadMessageId);
    }
  }

  pointer(channelId: string, userId: string): string | null {
    return this.pointers.get(channelId)?.get(userId) ?? null;
  }

  setPointer(channelId: string, userId: string, messageId: string | null): void {
    let pointers = this.pointers.get(channelId);
    if (!pointers) {
      pointers = new SvelteMap();
      this.pointers.set(channelId, pointers);
    }
    pointers.set(userId, messageId);
  }

  /** Other members whose latest read position is exactly this message. */
  seenByUsers(channelId: string, messageId: string, viewerId: string): string[] {
    const pointers = this.pointers.get(channelId);
    if (!pointers) return [];
    return [...pointers]
      .filter(([userId, pointer]) => userId !== viewerId && pointer === messageId)
      .map(([userId]) => userId);
  }

  /**
   * Sends `read` over the socket; falls back to REST when the socket is down
   * so closing a tab while offline still advances the pointer.
   */
  async markRead(channelId: string, messageId: string, viewerId: string): Promise<void> {
    if (this.#client.send({ t: 'read', channelId, messageId })) return;
    try {
      await this.#api.markChannelRead(channelId, messageId);
      this.setPointer(channelId, viewerId, messageId);
    } catch {
      // Best effort: the next visible/focused frame retries.
    }
  }

  reset(): void {
    this.pointers.clear();
  }
}

export const read = new ReadStore();
