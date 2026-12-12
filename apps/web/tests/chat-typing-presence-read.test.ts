import type { ChannelMemberSummary, MessageDto } from '@collab/shared';
import MessageList from '$lib/features/chat/MessageList.svelte';
import PresenceDot from '$lib/features/chat/presence/PresenceDot.svelte';
import SeenBy from '$lib/features/chat/read/SeenBy.svelte';
import { ReadStore } from '$lib/features/chat/read/store.svelte';
import TypingIndicator from '$lib/features/chat/typing/TypingIndicator.svelte';
import {
  TypingStore,
  TYPING_EXPIRY_MS,
  TYPING_THROTTLE_MS,
} from '$lib/features/chat/typing/store.svelte';
import { presence } from '$lib/stores/presence.svelte';
import type { WsClient } from '$lib/ws/client';
import { cleanup, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewer = 'user-me';
const CHANNEL = 'channel-1';

interface FakeClient {
  on: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
}

function fakeClient(sendResult = true): FakeClient {
  return { on: vi.fn(() => () => {}), send: vi.fn(() => sendResult) };
}

function member(
  userId: string,
  name: string,
  lastReadMessageId: string | null = null,
): ChannelMemberSummary {
  return { userId, name, avatarUrl: null, joinedAt: 1, muted: false, lastReadMessageId };
}

function message(id: string, authorId = 'user-2'): MessageDto {
  return {
    id,
    channelId: CHANNEL,
    authorId,
    kind: 'user',
    body: `Body ${id}`,
    clientMsgId: null,
    createdAt: Date.UTC(2026, 0, 2, 12),
    editedAt: null,
    deleted: false,
    reactions: [],
    attachments: [],
  };
}

afterEach(() => {
  cleanup();
  presence.reset();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('TypingStore', () => {
  it('marks other users, expires after 5 s and never shows the viewer', () => {
    vi.useFakeTimers();
    const store = new TypingStore(fakeClient() as unknown as WsClient);
    const members = [
      member(viewer, 'Me'),
      member('user-2', 'Maria'),
      member('user-3', 'John'),
      member('user-4', 'Priya'),
    ];

    store.mark(CHANNEL, 'user-2');
    expect(store.label(CHANNEL, viewer, members)).toBe('Maria is typing…');

    store.mark(CHANNEL, 'user-3');
    expect(store.label(CHANNEL, viewer, members)).toBe('Maria and John are typing…');

    store.mark(CHANNEL, 'user-4');
    expect(store.label(CHANNEL, viewer, members)).toBe('3 people are typing…');

    store.mark(CHANNEL, viewer);
    expect(store.users(CHANNEL, viewer)).toEqual(['user-2', 'user-3', 'user-4']);

    vi.advanceTimersByTime(TYPING_EXPIRY_MS);
    expect(store.label(CHANNEL, viewer, members)).toBe('');
  });

  it('throttles start to one per 3 s and sends stop only after a start', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T12:00:00Z'));
    const client = fakeClient();
    const store = new TypingStore(client as unknown as WsClient);

    expect(store.start(CHANNEL)).toBe(true);
    expect(store.start(CHANNEL)).toBe(false);
    expect(client.send).toHaveBeenCalledTimes(1);
    expect(client.send).toHaveBeenCalledWith({ t: 'typing', channelId: CHANNEL, state: 'start' });

    vi.advanceTimersByTime(TYPING_THROTTLE_MS);
    expect(store.start(CHANNEL)).toBe(true);
    expect(client.send).toHaveBeenCalledTimes(2);

    store.stop(CHANNEL);
    expect(client.send).toHaveBeenLastCalledWith({
      t: 'typing',
      channelId: CHANNEL,
      state: 'stop',
    });
    store.stop(CHANNEL);
    expect(client.send).toHaveBeenCalledTimes(3);
  });
});

describe('TypingIndicator', () => {
  it('renders one line and filters the viewer', async () => {
    vi.useFakeTimers();
    const store = new TypingStore(fakeClient() as unknown as WsClient);
    const members = [member(viewer, 'Me'), member('user-2', 'Maria')];
    render(TypingIndicator, { props: { channelId: CHANNEL, members, viewerId: viewer, store } });

    store.mark(CHANNEL, 'user-2');
    await tick();
    expect(screen.getByTestId('typing-indicator')).toHaveTextContent('Maria is typing…');

    store.clear(CHANNEL, 'user-2');
    store.mark(CHANNEL, viewer);
    await tick();
    expect(screen.getByTestId('typing-indicator')).toHaveTextContent('');
  });
});

describe('PresenceDot', () => {
  it('labels active, idle and offline with a tooltip and hidden text', async () => {
    const { container } = render(PresenceDot, { props: { userId: 'user-2' } });

    presence.set('user-2', 'active');
    await tick();
    expect(screen.getByTitle('Online')).toBeVisible();
    expect(container).toHaveTextContent('Online');

    presence.set('user-2', 'idle');
    await tick();
    expect(screen.getByTitle('Away')).toBeVisible();
    expect(container).toHaveTextContent('Away');

    presence.set('user-2', 'offline');
    await tick();
    expect(screen.getByTitle('Offline')).toBeVisible();
    expect(container).toHaveTextContent('Offline');
    expect(container.querySelector('[data-presence="offline"]')).not.toBeNull();
  });
});

describe('SeenBy', () => {
  it('renders an accessible avatar stack for the latest read position', () => {
    render(SeenBy, {
      props: { users: [member('user-2', 'Maria'), member('user-3', 'John')] },
    });
    expect(screen.getByRole('group', { name: 'Seen by Maria, John' })).toBeVisible();
    expect(screen.getByText('Seen by')).toBeVisible();
  });
});

describe('MessageList unread divider and receipts', () => {
  it('places the divider before the first unread message and seen-by at the pointer', () => {
    render(MessageList, {
      props: {
        items: [message('m1', viewer), message('m2'), message('m3')],
        pending: [],
        members: [member(viewer, 'Me'), member('user-2', 'Maria', 'm2')],
        viewerId: viewer,
        channelKind: 'dm',
        channelId: CHANNEL,
        announce: false,
        hasMoreBefore: false,
        loadingOlder: false,
        viewerLastReadId: 'm1',
        showReadDivider: true,
        receiptsEnabled: true,
        onloadolder: vi.fn(),
        onjumplatest: vi.fn(),
        onretry: vi.fn(),
        onreact: vi.fn(),
        onedit: vi.fn(),
        ondelete: vi.fn(),
      },
    });

    expect(screen.getByTestId('unread-divider')).toHaveTextContent('New messages');
    expect(screen.getByRole('group', { name: 'Seen by Maria' })).toBeVisible();
  });

  it('marks the newest message read only while the window is focused', async () => {
    const onread = vi.fn();
    const props = {
      items: [message('m1', viewer), message('m2')],
      pending: [],
      members: [member(viewer, 'Me'), member('user-2', 'Maria')],
      viewerId: viewer,
      channelKind: 'workspace' as const,
      channelId: CHANNEL,
      announce: false,
      hasMoreBefore: false,
      loadingOlder: false,
      onloadolder: vi.fn(),
      onjumplatest: vi.fn(),
      onretry: vi.fn(),
      onreact: vi.fn(),
      onedit: vi.fn(),
      ondelete: vi.fn(),
      onread,
    };

    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    render(MessageList, { props });
    await tick();
    expect(onread).not.toHaveBeenCalled();

    focus.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    expect(onread).toHaveBeenCalledWith('m2');
  });
});

describe('ReadStore', () => {
  it('hydrates pointers, tracks updates and falls back to REST', async () => {
    let onRead:
      ((frame: { channelId: string; userId: string; messageId: string }) => void) | undefined;
    const client = {
      on: vi.fn(
        (
          event: string,
          listener: (frame: { channelId: string; userId: string; messageId: string }) => void,
        ) => {
          if (event === 'read.updated') onRead = listener;
          return () => {};
        },
      ),
      send: vi.fn(() => false),
    };
    const api = { markChannelRead: vi.fn(async () => {}) };
    const store = new ReadStore(client as unknown as WsClient, api);

    store.hydrate({
      id: CHANNEL,
      kind: 'dm',
      members: [member(viewer, 'Me', 'm1'), member('user-2', 'Maria', 'm2')],
    } as never);
    expect(store.seenByUsers(CHANNEL, 'm2', viewer)).toEqual(['user-2']);
    expect(store.pointer(CHANNEL, viewer)).toBe('m1');

    onRead?.({ channelId: CHANNEL, userId: 'user-2', messageId: 'm3' });
    expect(store.pointer(CHANNEL, 'user-2')).toBe('m3');

    await store.markRead(CHANNEL, 'm4', viewer);
    expect(api.markChannelRead).toHaveBeenCalledWith(CHANNEL, 'm4');
    expect(store.pointer(CHANNEL, viewer)).toBe('m4');
  });
});
