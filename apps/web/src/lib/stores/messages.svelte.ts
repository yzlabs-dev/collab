import {
  MessageDto,
  MessageReactionState,
  PollDto,
  type AckFrame,
  type MessageAttachmentDto,
  type MessageDto as Message,
  type MessageReactionSummary,
} from '@collab/shared';
import { SvelteMap } from 'svelte/reactivity';
import { chatApi } from '$lib/features/chat/api';
import { ws, type WsClient } from '$lib/ws/client';

const SEND_ACK_TIMEOUT_MS = 20_000;
const PAGE_LIMIT = 50;
const BACKFILL_LIMIT = 100;
const BACKFILL_MAX_PAGES = 50;

export type PendingStatus = 'pending' | 'failed';

export interface OutgoingAttachments {
  attachmentFileIds?: string[];
  shareDocumentIds?: string[];
  /** Optimistic DTOs so pending messages can render their attachments. */
  attachments?: MessageAttachmentDto[];
}

export interface PendingMessage {
  clientMsgId: string;
  channelId: string;
  authorId: string;
  body: string;
  createdAt: number;
  status: PendingStatus;
  error: string;
  requestId: string | null;
  attachmentFileIds: string[];
  shareDocumentIds: string[];
  attachments: MessageAttachmentDto[];
}

/** Reactive per-channel thread. */
export class ThreadState {
  items = $state<Message[]>([]);
  pending = $state<PendingMessage[]>([]);
  loading = $state(false);
  loadingOlder = $state(false);
  loaded = $state(false);
  error = $state('');
  hasMoreBefore = $state(false);
  hasMoreAfter = $state(false);
  aroundId = $state<string | null>(null);
}

function requestId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function insertMessage(items: Message[], message: Message): Message[] {
  const index = items.findIndex((item) => item.id === message.id);
  if (index !== -1) {
    const next = [...items];
    next[index] = message;
    return next;
  }
  let at = items.findIndex((item) => item.id > message.id);
  if (at === -1) at = items.length;
  return [...items.slice(0, at), message, ...items.slice(at)];
}

function mergeMessages(items: Message[], incoming: Message[]): Message[] {
  let next = items;
  for (const message of incoming) next = insertMessage(next, message);
  return next;
}

/**
 * Message threads keyed by channel. REST loads history, WS frames keep it live,
 * and reconnect backfill uses `after=lastKnownId` until `hasMoreAfter` is false
 * (`docs/REALTIME_CHAT.md` §4). De-duplication is always by message id.
 */
export class MessagesStore {
  threads = new SvelteMap<string, ThreadState>();

  #client: WsClient;
  #api: typeof chatApi;
  #acks = new SvelteMap<string, { channelId: string; clientMsgId: string }>();
  #ackTimers = new SvelteMap<string, ReturnType<typeof setTimeout>>();
  #loadTokens = new SvelteMap<string, number>();

  constructor(client: WsClient = ws, api: typeof chatApi = chatApi) {
    this.#client = client;
    this.#api = api;
    client.on('message.created', ({ message }) => this.receive(message));
    client.on('message.updated', ({ message }) => this.receive(message));
    client.on('reaction.updated', ({ channelId, messageId, reactions }) => {
      this.setReactions(channelId, messageId, reactions);
    });
    client.on('poll.updated', ({ channelId, messageId, poll }) => {
      this.applyPoll(channelId, messageId, poll);
    });
    client.on('channel.removed', ({ channelId }) => {
      this.threads.delete(channelId);
    });
    client.on('ack', (ack) => this.#handleAck(ack));
  }

  thread(channelId: string): ThreadState {
    let thread = this.threads.get(channelId);
    if (!thread) {
      thread = new ThreadState();
      this.threads.set(channelId, thread);
    }
    return thread;
  }

  receive(message: Message): void {
    const thread = this.threads.get(message.channelId);
    if (!thread) return;
    thread.items = insertMessage(thread.items, message);
    if (message.clientMsgId) this.#settlePending(message.channelId, message.clientMsgId);
  }

  async loadInitial(channelId: string, around?: string | null): Promise<void> {
    const thread = this.thread(channelId);
    const token = (this.#loadTokens.get(channelId) ?? 0) + 1;
    this.#loadTokens.set(channelId, token);
    thread.loading = true;
    thread.error = '';
    thread.aroundId = around ?? null;
    try {
      const page = await this.#api.messages(
        channelId,
        around ? { around, limit: PAGE_LIMIT } : { limit: PAGE_LIMIT },
      );
      if (this.#loadTokens.get(channelId) !== token) return;
      thread.items = page.items;
      thread.hasMoreBefore = page.hasMoreBefore;
      thread.hasMoreAfter = page.hasMoreAfter;
      thread.loaded = true;
    } catch (cause) {
      if (this.#loadTokens.get(channelId) !== token) return;
      thread.error = cause instanceof Error ? cause.message : 'Could not load messages.';
    } finally {
      if (this.#loadTokens.get(channelId) === token) thread.loading = false;
    }
  }

  async loadLatest(channelId: string): Promise<void> {
    const thread = this.thread(channelId);
    thread.loading = true;
    thread.error = '';
    thread.aroundId = null;
    try {
      const page = await this.#api.messages(channelId, { limit: PAGE_LIMIT });
      thread.items = page.items;
      thread.hasMoreBefore = page.hasMoreBefore;
      thread.hasMoreAfter = page.hasMoreAfter;
      thread.loaded = true;
    } catch (cause) {
      thread.error = cause instanceof Error ? cause.message : 'Could not load messages.';
    } finally {
      thread.loading = false;
    }
  }

  async loadOlder(channelId: string): Promise<void> {
    const thread = this.threads.get(channelId);
    if (!thread || !thread.hasMoreBefore || thread.loadingOlder) return;
    const oldest = thread.items[0]?.id;
    if (!oldest) return;

    thread.loadingOlder = true;
    thread.error = '';
    try {
      const page = await this.#api.messages(channelId, {
        before: oldest,
        limit: PAGE_LIMIT,
      });
      thread.items = mergeMessages(page.items, thread.items);
      thread.hasMoreBefore = page.hasMoreBefore;
    } catch (cause) {
      thread.error = cause instanceof Error ? cause.message : 'Could not load older messages.';
    } finally {
      thread.loadingOlder = false;
    }
  }

  /** Called after `ready`: fetch everything newer than the last known id. */
  async backfill(channelId: string): Promise<void> {
    const thread = this.threads.get(channelId);
    if (!thread?.loaded) return;

    let after = thread.items.at(-1)?.id;
    if (!after) {
      await this.loadLatest(channelId);
      return;
    }

    try {
      for (let page = 0; page < BACKFILL_MAX_PAGES; page += 1) {
        const result = await this.#api.messages(channelId, {
          after,
          limit: BACKFILL_LIMIT,
        });
        if (result.items.length > 0) {
          thread.items = mergeMessages(thread.items, result.items);
          after = result.items.at(-1)!.id;
        }
        if (!result.hasMoreAfter || result.items.length === 0) break;
      }
      thread.hasMoreAfter = false;
    } catch (cause) {
      thread.error =
        cause instanceof Error ? cause.message : 'Could not catch up on missed messages.';
    }
  }

  /** Backfills every channel this tab has opened. */
  async backfillLoaded(): Promise<void> {
    const loaded = [...this.threads.entries()]
      .filter(([, thread]) => thread.loaded)
      .map(([channelId]) => channelId);
    await Promise.all(loaded.map((channelId) => this.backfill(channelId)));
  }

  send(
    channelId: string,
    body: string,
    authorId: string,
    options: OutgoingAttachments = {},
  ): PendingMessage | null {
    const trimmed = body.trim();
    const attachmentFileIds = options.attachmentFileIds ?? [];
    const shareDocumentIds = options.shareDocumentIds ?? [];
    if (!trimmed && attachmentFileIds.length === 0 && shareDocumentIds.length === 0) return null;
    const thread = this.thread(channelId);
    const pending: PendingMessage = {
      clientMsgId: requestId(),
      channelId,
      authorId,
      body: trimmed,
      createdAt: Date.now(),
      status: 'pending',
      error: '',
      requestId: null,
      attachmentFileIds,
      shareDocumentIds,
      attachments: options.attachments ?? [],
    };
    thread.pending = [...thread.pending, pending];
    this.#dispatch(pending);
    return pending;
  }

  /** Retries with the same `clientMsgId`, so the server de-duplicates it. */
  retry(channelId: string, clientMsgId: string): void {
    const thread = this.threads.get(channelId);
    const pending = thread?.pending.find((item) => item.clientMsgId === clientMsgId);
    if (!pending) return;
    this.#dispatch(pending);
  }

  /** Drops a failed optimistic message and cancels its pending ack. */
  discard(channelId: string, clientMsgId: string): void {
    const thread = this.threads.get(channelId);
    if (!thread) return;
    const pending = thread.pending.find((item) => item.clientMsgId === clientMsgId);
    if (!pending) return;
    if (pending.requestId) this.#clearRequest(pending.requestId);
    thread.pending = thread.pending.filter((item) => item.clientMsgId !== clientMsgId);
  }

  async edit(channelId: string, messageId: string, body: string): Promise<void> {
    const trimmed = body.trim();
    if (!trimmed) throw new Error('A message cannot be empty.');
    const thread = this.threads.get(channelId);
    const index = thread?.items.findIndex((item) => item.id === messageId) ?? -1;
    const previous = index >= 0 ? thread!.items[index]! : null;
    if (previous && thread) {
      const next = [...thread.items];
      next[index] = { ...previous, body: trimmed, editedAt: Date.now() };
      thread.items = next;
    }

    try {
      if (!this.#client.connected) {
        const updated = await this.#api.editMessage(messageId, { body: trimmed });
        this.receive(updated);
        return;
      }
      const ack = await this.#client.request({
        t: 'message.edit',
        id: requestId(),
        messageId,
        body: trimmed,
      });
      if (!ack.ok) throw new Error(ack.error?.message ?? 'Could not edit the message.');
      if (ack.data) {
        const parsed = MessageDto.safeParse(ack.data);
        if (parsed.success) this.receive(parsed.data);
      }
    } catch (cause) {
      if (previous && thread) {
        const next = [...thread.items];
        const current = next.findIndex((item) => item.id === messageId);
        if (current !== -1) next[current] = previous;
        thread.items = next;
      }
      throw cause;
    }
  }

  async remove(channelId: string, messageId: string): Promise<void> {
    const thread = this.threads.get(channelId);
    const index = thread?.items.findIndex((item) => item.id === messageId) ?? -1;
    const previous = index >= 0 ? thread!.items[index]! : null;
    if (previous && thread) {
      const next = [...thread.items];
      next[index] = { ...previous, body: '', deleted: true, reactions: [], editedAt: null };
      thread.items = next;
    }

    try {
      if (!this.#client.connected) {
        await this.#api.deleteMessage(messageId);
        return;
      }
      const ack = await this.#client.request({
        t: 'message.delete',
        id: requestId(),
        messageId,
      });
      if (!ack.ok) throw new Error(ack.error?.message ?? 'Could not delete the message.');
    } catch (cause) {
      if (previous && thread) {
        const next = [...thread.items];
        const current = next.findIndex((item) => item.id === messageId);
        if (current !== -1) next[current] = previous;
        thread.items = next;
      }
      throw cause;
    }
  }

  /** Replaces one message's poll after a vote, close or live broadcast. */
  applyPoll(channelId: string, messageId: string, poll: PollDto): void {
    const thread = this.threads.get(channelId);
    if (!thread) return;
    const index = thread.items.findIndex((item) => item.id === messageId);
    const current = index >= 0 ? thread.items[index]! : null;
    if (!current) return;
    const next = [...thread.items];
    next[index] = { ...current, poll };
    thread.items = next;
  }

  async votePoll(
    channelId: string,
    messageId: string,
    pollId: string,
    optionIds: string[],
  ): Promise<void> {
    this.applyPoll(channelId, messageId, await this.#api.votePoll(pollId, optionIds));
  }

  async clearPollVotes(channelId: string, messageId: string, pollId: string): Promise<void> {
    this.applyPoll(channelId, messageId, await this.#api.clearPollVotes(pollId));
  }

  async closePoll(channelId: string, messageId: string, pollId: string): Promise<void> {
    this.applyPoll(channelId, messageId, await this.#api.closePoll(pollId));
  }

  async toggleReaction(
    channelId: string,
    messageId: string,
    emoji: string,
    userId: string,
  ): Promise<void> {
    const thread = this.threads.get(channelId);
    const message = thread?.items.find((item) => item.id === messageId);
    if (!thread || !message) return;
    const snapshot = message.reactions;
    const existing = snapshot.find((reaction) => reaction.emoji === emoji);
    const on = !(existing?.userIds.includes(userId) ?? false);
    const optimistic = snapshot.map((reaction) =>
      reaction.emoji === emoji
        ? {
            ...reaction,
            userIds: on
              ? [...reaction.userIds, userId]
              : reaction.userIds.filter((id) => id !== userId),
          }
        : reaction,
    );
    if (!existing && on) optimistic.push({ emoji, userIds: [userId] });
    this.setReactions(
      channelId,
      messageId,
      optimistic.filter((reaction) => reaction.userIds.length > 0),
    );

    try {
      if (!this.#client.connected) {
        this.setReactions(
          channelId,
          messageId,
          (await this.#api.setReaction(messageId, emoji, on)).reactions,
        );
        return;
      }
      const ack = await this.#client.request({
        t: 'reaction.set',
        id: requestId(),
        messageId,
        emoji,
        on,
      });
      if (!ack.ok) throw new Error(ack.error?.message ?? 'Could not update the reaction.');
      if (ack.data) {
        const parsed = MessageReactionState.safeParse(ack.data);
        if (parsed.success) this.setReactions(channelId, messageId, parsed.data.reactions);
      }
    } catch (cause) {
      this.setReactions(channelId, messageId, snapshot);
      throw cause;
    }
  }

  setReactions(channelId: string, messageId: string, reactions: MessageReactionSummary[]): void {
    const thread = this.threads.get(channelId);
    if (!thread) return;
    const index = thread.items.findIndex((item) => item.id === messageId);
    if (index === -1) return;
    const next = [...thread.items];
    next[index] = { ...next[index]!, reactions };
    thread.items = next;
  }

  #dispatch(pending: PendingMessage): void {
    if (pending.requestId) this.#clearRequest(pending.requestId);
    pending.status = 'pending';
    pending.error = '';

    const id = requestId();
    pending.requestId = id;
    this.#acks.set(id, {
      channelId: pending.channelId,
      clientMsgId: pending.clientMsgId,
    });
    const timer = setTimeout(() => {
      this.#ackTimers.delete(id);
      this.#acks.delete(id);
      this.#markFailed(
        pending.channelId,
        pending.clientMsgId,
        'The server did not acknowledge the message. Retry to send it again.',
      );
    }, SEND_ACK_TIMEOUT_MS);
    this.#ackTimers.set(id, timer);

    const sent = this.#client.send({
      t: 'message.send',
      id,
      channelId: pending.channelId,
      clientMsgId: pending.clientMsgId,
      body: pending.body,
      ...(pending.attachmentFileIds.length > 0
        ? { attachmentFileIds: pending.attachmentFileIds }
        : {}),
      ...(pending.shareDocumentIds.length > 0
        ? { shareDocumentIds: pending.shareDocumentIds }
        : {}),
    });
    if (!sent) this.#sendViaRest(pending);
  }

  async #sendViaRest(pending: PendingMessage): Promise<void> {
    this.#clearRequest(pending.requestId);
    pending.requestId = null;
    try {
      const message = await this.#api.sendMessage(pending.channelId, {
        clientMsgId: pending.clientMsgId,
        body: pending.body,
        ...(pending.attachmentFileIds.length > 0
          ? { attachmentFileIds: pending.attachmentFileIds }
          : {}),
        ...(pending.shareDocumentIds.length > 0
          ? { shareDocumentIds: pending.shareDocumentIds }
          : {}),
      });
      this.receive(message);
    } catch (cause) {
      this.#markFailed(
        pending.channelId,
        pending.clientMsgId,
        cause instanceof Error ? cause.message : 'Could not send the message.',
      );
    }
  }

  #handleAck(ack: AckFrame): void {
    const info = this.#acks.get(ack.id);
    if (!info) return;
    this.#clearRequest(ack.id);

    if (!ack.ok) {
      this.#markFailed(
        info.channelId,
        info.clientMsgId,
        ack.error?.message ?? 'Could not send the message.',
      );
      return;
    }
    if (ack.data) {
      const parsed = MessageDto.safeParse(ack.data);
      if (parsed.success) this.receive(parsed.data);
    }
    this.#settlePending(info.channelId, info.clientMsgId);
  }

  #settlePending(channelId: string, clientMsgId: string): void {
    const thread = this.threads.get(channelId);
    if (!thread) return;
    if (thread.pending.some((item) => item.clientMsgId === clientMsgId)) {
      thread.pending = thread.pending.filter((item) => item.clientMsgId !== clientMsgId);
    }
    for (const [id, info] of this.#acks) {
      if (info.clientMsgId === clientMsgId) this.#clearRequest(id);
    }
  }

  #markFailed(channelId: string, clientMsgId: string, message: string): void {
    const thread = this.threads.get(channelId);
    const pending = thread?.pending.find((item) => item.clientMsgId === clientMsgId);
    if (!pending) return;
    pending.status = 'failed';
    pending.error = message;
  }

  #clearRequest(id: string | null): void {
    if (!id) return;
    const timer = this.#ackTimers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.#ackTimers.delete(id);
    }
    this.#acks.delete(id);
  }

  reset(): void {
    for (const timer of this.#ackTimers.values()) clearTimeout(timer);
    this.#ackTimers.clear();
    this.#acks.clear();
    this.threads.clear();
  }
}

export const messages = new MessagesStore();
