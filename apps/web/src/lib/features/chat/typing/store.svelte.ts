import type { ChannelMemberSummary } from '@collab/shared';
import { SvelteMap } from 'svelte/reactivity';
import { ws, type WsClient } from '$lib/ws/client';

/** A typing indicator disappears this long after the last `start`. */
export const TYPING_EXPIRY_MS = 5_000;
/** Clients send at most one `start` per channel in this window. */
export const TYPING_THROTTLE_MS = 3_000;

interface TypingSocket {
  on: WsClient['on'];
  send: WsClient['send'];
}

/**
 * Ephemeral typing state (`docs/REALTIME_CHAT.md` §4–5). Incoming `typing`
 * frames are kept in memory with a 5 s expiry; outgoing `start` frames are
 * throttled to one per 3 s per channel so holding a key cannot flood the
 * socket. Nothing here is persisted.
 */
export class TypingStore {
  /** channelId → userId → expiry timestamp. */
  readonly active = new SvelteMap<string, SvelteMap<string, number>>();
  #client: TypingSocket;
  #expiryTimers = new SvelteMap<string, ReturnType<typeof setTimeout>>();
  #lastStart = new SvelteMap<string, number>();

  constructor(client: TypingSocket = ws) {
    this.#client = client;
    client.on('typing', ({ channelId, userId, state }) => {
      if (state === 'start') this.mark(channelId, userId);
      else this.clear(channelId, userId);
    });
  }

  /** Records an incoming start and (re)arms its 5 s expiry. */
  mark(channelId: string, userId: string): void {
    let users = this.active.get(channelId);
    if (!users) {
      users = new SvelteMap();
      this.active.set(channelId, users);
    }
    users.set(userId, Date.now() + TYPING_EXPIRY_MS);

    const key = `${channelId}:${userId}`;
    clearTimeout(this.#expiryTimers.get(key));
    this.#expiryTimers.set(
      key,
      setTimeout(() => {
        this.#expiryTimers.delete(key);
        this.clear(channelId, userId);
      }, TYPING_EXPIRY_MS),
    );
  }

  /** Removes one user's indicator and cancels its timer. */
  clear(channelId: string, userId: string): void {
    const key = `${channelId}:${userId}`;
    const timer = this.#expiryTimers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.#expiryTimers.delete(key);
    }
    const users = this.active.get(channelId);
    if (!users) return;
    users.delete(userId);
    if (users.size === 0) this.active.delete(channelId);
  }

  /** Other members currently typing in the channel, never the viewer. */
  users(channelId: string, viewerId: string): string[] {
    const users = this.active.get(channelId);
    if (!users) return [];
    const now = Date.now();
    return [...users]
      .filter(([userId, expiresAt]) => userId !== viewerId && expiresAt > now)
      .map(([userId]) => userId);
  }

  /** Sends `start` at most once per `TYPING_THROTTLE_MS`; no-op when empty. */
  start(channelId: string): boolean {
    const now = Date.now();
    const last = this.#lastStart.get(channelId) ?? 0;
    if (now - last < TYPING_THROTTLE_MS) return false;
    if (!this.#client.send({ t: 'typing', channelId, state: 'start' })) return false;
    this.#lastStart.set(channelId, now);
    return true;
  }

  /** Sends `stop` when this client previously announced typing. */
  stop(channelId: string): void {
    if (!this.#lastStart.has(channelId)) return;
    this.#lastStart.delete(channelId);
    this.#client.send({ t: 'typing', channelId, state: 'stop' });
  }

  /** Human text for the indicator line; empty when nobody is typing. */
  label(channelId: string, viewerId: string, members: ChannelMemberSummary[]): string {
    const typing = this.users(channelId, viewerId);
    if (typing.length === 0) return '';
    if (typing.length === 1) {
      return `${this.#name(typing[0]!, members)} is typing…`;
    }
    if (typing.length === 2) {
      return `${this.#name(typing[0]!, members)} and ${this.#name(typing[1]!, members)} are typing…`;
    }
    return `${typing.length} people are typing…`;
  }

  reset(): void {
    for (const timer of this.#expiryTimers.values()) clearTimeout(timer);
    this.#expiryTimers.clear();
    this.#lastStart.clear();
    this.active.clear();
  }

  #name(userId: string, members: ChannelMemberSummary[]): string {
    return members.find((member) => member.userId === userId)?.name ?? 'Someone';
  }
}

export const typing = new TypingStore();
