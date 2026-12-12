import type { ChannelDto } from '@collab/shared';
import { chatApi } from '$lib/features/chat/api';
import { chatUnreadTotal, setChatAppBadge } from '$lib/features/chat/read/badges';
import { ws, type WsClient } from '$lib/ws/client';

/**
 * Channel list shared by chat routes, the Home unread slot and WS events.
 * Unread and mention counters come from `GET /channels` and stay live through
 * `unread.updated`.
 */
export class ChannelsStore {
  items = $state<ChannelDto[]>([]);
  loading = $state(false);
  loaded = $state(false);
  error = $state('');

  #request = 0;

  constructor(client: WsClient = ws) {
    client.on('channel.created', ({ channel }) => this.upsert(channel));
    client.on('channel.updated', ({ channel }) => this.upsert(channel));
    client.on('channel.removed', ({ channelId }) => this.remove(channelId));
    client.on('unread.updated', ({ channelId, unreadCount, mentionCount }) => {
      this.applyUnread(channelId, unreadCount, mentionCount);
    });
  }

  get(id: string): ChannelDto | undefined {
    return this.items.find((channel) => channel.id === id);
  }

  async load(force = false, projectId?: string): Promise<ChannelDto[]> {
    if (this.loaded && !force && !projectId) return this.items;
    const request = ++this.#request;
    this.loading = true;
    this.error = '';
    try {
      const channels = await chatApi.listChannels(projectId);
      if (request !== this.#request) return this.items;
      if (projectId) {
        const others = this.items.filter((channel) => channel.projectId !== projectId);
        this.items = [...others, ...channels];
      } else {
        this.items = channels;
      }
      this.loaded = true;
      this.syncBadge();
      return this.items;
    } catch (cause) {
      if (request === this.#request) {
        this.error = cause instanceof Error ? cause.message : 'Could not load channels.';
      }
      return this.items;
    } finally {
      if (request === this.#request) this.loading = false;
    }
  }

  async refresh(): Promise<void> {
    await this.load(true);
  }

  /** Fetches one channel even when it is absent from the list (e.g. archived). */
  async refreshChannel(id: string): Promise<ChannelDto | null> {
    try {
      const channel = await chatApi.channel(id);
      this.upsert(channel);
      return channel;
    } catch {
      return null;
    }
  }

  upsert(channel: ChannelDto): void {
    const index = this.items.findIndex((item) => item.id === channel.id);
    if (index === -1) this.items = [...this.items, channel];
    else {
      const next = [...this.items];
      next[index] = channel;
      this.items = next;
    }
    this.syncBadge();
  }

  remove(id: string): void {
    this.items = this.items.filter((channel) => channel.id !== id);
    this.syncBadge();
  }

  applyUnread(channelId: string, unreadCount: number, mentionCount: number): void {
    const index = this.items.findIndex((channel) => channel.id === channelId);
    if (index === -1) return;
    const next = [...this.items];
    const current = next[index]!;
    next[index] = { ...current, unreadCount, mentionCount };
    this.items = next;
    this.syncBadge();
  }

  async join(id: string): Promise<ChannelDto> {
    const channel = await chatApi.joinChannel(id);
    this.upsert(channel);
    return channel;
  }

  async create(input: Parameters<typeof chatApi.createChannel>[0]): Promise<ChannelDto> {
    const channel = await chatApi.createChannel(input);
    this.upsert(channel);
    return channel;
  }

  async openDm(userId: string): Promise<ChannelDto> {
    const channel = await chatApi.getOrCreateDm(userId);
    this.upsert(channel);
    return channel;
  }

  reset(): void {
    this.items = [];
    this.loaded = false;
    this.error = '';
    setChatAppBadge(0);
  }

  private syncBadge(): void {
    setChatAppBadge(chatUnreadTotal(this.items));
  }
}

export const channels = new ChannelsStore();
