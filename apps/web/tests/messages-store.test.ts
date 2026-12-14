import { createIdGenerator, type MessageDto, type MessagePage } from '@collab/shared';
import { chatApi } from '$lib/features/chat/api';
import { MessagesStore } from '$lib/stores/messages.svelte';
import { WsClient } from '$lib/ws/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

class MockSocket {
  static instances: MockSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(public url: string) {
    MockSocket.instances.push(this);
  }

  send(payload: string): void {
    this.sent.push(payload);
  }

  close(): void {
    this.readyState = 3;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  message(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) } as MessageEvent);
  }
}

const ids = createIdGenerator();
const CHANNEL = ids.ulid();

function message(id: string, overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id,
    channelId: CHANNEL,
    authorId: 'user-1',
    kind: 'user',
    body: `Message ${id}`,
    clientMsgId: null,
    createdAt: Date.UTC(2026, 0, 1),
    editedAt: null,
    deleted: false,
    reactions: [],
    attachments: [],
    ...overrides,
  };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function page(items: MessageDto[], hasMoreAfter: boolean): MessagePage {
  return { items, hasMoreBefore: true, hasMoreAfter };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  MockSocket.instances = [];
});

describe('MessagesStore', () => {
  it('backfills after the last known id, follows pages and de-duplicates', async () => {
    const m1 = ids.ulid();
    const m2 = ids.ulid();
    const m3 = ids.ulid();
    const m4 = ids.ulid();
    const initial = page([message(m1), message(m2)], false);
    const firstGap = page([message(m2), message(m3)], true);
    const secondGap = page([message(m3), message(m4)], false);
    const urls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('after=')) {
          return json(url.includes(`after=${m2}`) ? firstGap : secondGap);
        }
        return json(initial);
      }),
    );

    const client = new WsClient({
      url: 'ws://test/api/v1/ws',
      WebSocketImpl: MockSocket as unknown as typeof WebSocket,
    });
    const store = new MessagesStore(client, chatApi);
    await store.loadInitial(CHANNEL);
    const thread = store.thread(CHANNEL);
    expect(thread.items.map((item) => item.id)).toEqual([m1, m2]);

    await store.backfill(CHANNEL);
    expect(thread.items.map((item) => item.id)).toEqual([m1, m2, m3, m4]);
    expect(new Set(thread.items.map((item) => item.id)).size).toBe(4);
    expect(thread.hasMoreAfter).toBe(false);
    expect(urls.some((url) => url.includes(`after=${m2}`))).toBe(true);
    expect(urls.some((url) => url.includes(`after=${m3}`))).toBe(true);
    store.reset();
    client.disconnect();
  });

  it('marks a failed send and retries with the same clientMsgId', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(page([], false))),
    );
    const client = new WsClient({
      url: 'ws://test/api/v1/ws',
      WebSocketImpl: MockSocket as unknown as typeof WebSocket,
    });
    const store = new MessagesStore(client, chatApi);
    client.connect();
    const socket = MockSocket.instances[0]!;
    socket.open();

    const pending = store.send(CHANNEL, 'hello', 'user-1');
    expect(pending).not.toBeNull();
    const firstFrame = JSON.parse(socket.sent.at(-1)!) as {
      t: string;
      id: string;
      clientMsgId: string;
    };
    expect(firstFrame.t).toBe('message.send');

    socket.message({
      t: 'ack',
      id: firstFrame.id,
      ok: false,
      error: { code: 'internal', message: 'Write failed' },
    });
    expect(store.thread(CHANNEL).pending[0]?.status).toBe('failed');

    store.retry(CHANNEL, pending!.clientMsgId);
    const retryFrame = JSON.parse(socket.sent.at(-1)!) as { id: string; clientMsgId: string };
    expect(retryFrame.clientMsgId).toBe(firstFrame.clientMsgId);
    expect(retryFrame.id).not.toBe(firstFrame.id);

    const persisted = message(ids.ulid(), {
      clientMsgId: pending!.clientMsgId,
      body: 'hello',
    });
    socket.message({ t: 'message.created', message: persisted });
    const thread = store.thread(CHANNEL);
    expect(thread.pending).toHaveLength(0);
    expect(thread.items.map((item) => item.id)).toEqual([persisted.id]);

    store.reset();
    client.disconnect();
  });

  it('discards a failed optimistic message', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(page([], false))),
    );
    const client = new WsClient({
      url: 'ws://test/api/v1/ws',
      WebSocketImpl: MockSocket as unknown as typeof WebSocket,
    });
    const store = new MessagesStore(client, chatApi);
    client.connect();
    const socket = MockSocket.instances[0]!;
    socket.open();

    const pending = store.send(CHANNEL, 'discard me', 'user-1');
    const frame = JSON.parse(socket.sent.at(-1)!) as { id: string };
    socket.message({
      t: 'ack',
      id: frame.id,
      ok: false,
      error: { code: 'internal', message: 'Write failed' },
    });

    store.discard(CHANNEL, pending!.clientMsgId);
    expect(store.thread(CHANNEL).pending).toHaveLength(0);

    store.reset();
    client.disconnect();
  });

  it('applies message edits, deletes and reactions from WS frames', async () => {
    const id = ids.ulid();
    const channelId = CHANNEL;
    const original = message(id, { channelId, body: 'before' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(page([original], false))),
    );
    const client = new WsClient({
      url: 'ws://test/api/v1/ws',
      WebSocketImpl: MockSocket as unknown as typeof WebSocket,
    });
    const store = new MessagesStore(client, chatApi);
    client.connect();
    const socket = MockSocket.instances[0]!;
    socket.open();

    socket.message({ t: 'message.created', message: original });
    // The thread is not open yet, so the frame must not create state.
    expect(store.threads.get(channelId)).toBeUndefined();

    await store.loadInitial(channelId);
    socket.message({ t: 'message.updated', message: { ...original, body: 'after', editedAt: 2 } });
    expect(store.thread(channelId).items[0]?.body).toBe('after');

    socket.message({
      t: 'reaction.updated',
      channelId,
      messageId: id,
      reactions: [{ emoji: '👍', userIds: ['user-2'] }],
    });
    expect(store.thread(channelId).items[0]?.reactions[0]?.emoji).toBe('👍');

    socket.message({ t: 'message.updated', message: { ...original, deleted: true, body: '' } });
    expect(store.thread(channelId).items[0]?.deleted).toBe(true);

    store.reset();
    client.disconnect();
  });
});
