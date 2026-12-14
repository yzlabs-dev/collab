<!--
  MessageList: ascending messages with day separators and author/time grouping.
  The container is a `role="log"` live region; announcements can be disabled in
  chat settings. Older pages load on scroll up or from the explicit button,
  and "Jump to latest" appears when the reader is not at the bottom.
-->
<script lang="ts">
  import type { ChannelKind, ChannelMemberSummary, MessageDto } from '@collab/shared';
  import type { PendingMessage } from '$lib/stores/messages.svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { dayKey, dayLabel } from './format';
  import MessageItem from './MessageItem.svelte';
  import PendingMessageItem from './PendingMessageItem.svelte';
  import SeenBy from './read/SeenBy.svelte';
  import { read } from './read/store.svelte';

  export interface MessageListProps {
    items: MessageDto[];
    pending: PendingMessage[];
    members: ChannelMemberSummary[];
    viewerId: string;
    viewerIsAdmin?: boolean;
    channelKind: ChannelKind;
    channelId?: string;
    announce: boolean;
    hasMoreBefore: boolean;
    loadingOlder: boolean;
    aroundId?: string | null;
    /** Viewer's read pointer when the channel opened; null means never read. */
    viewerLastReadId?: string | null;
    /** Keeps the unread divider visible for the visit, even after marking read. */
    showReadDivider?: boolean;
    /** Receipts are limited to DMs and channels with at most ten members. */
    receiptsEnabled?: boolean;
    /** Unread count shown on the "Jump to latest" pill. */
    unreadCount?: number;
    onloadolder: () => Promise<void> | void;
    onjumplatest: () => Promise<void> | void;
    onretry: (clientMsgId: string) => void;
    ondiscard?: (clientMsgId: string) => void;
    onreact: (messageId: string, emoji: string) => Promise<void> | void;
    onedit: (messageId: string, body: string) => Promise<void> | void;
    ondelete: (messageId: string) => Promise<void> | void;
    onpollvote?: (messageId: string, pollId: string, optionIds: string[]) => Promise<void> | void;
    onpollclear?: (messageId: string, pollId: string) => Promise<void> | void;
    onpollclose?: (messageId: string, pollId: string) => Promise<void> | void;
    onread?: (messageId: string) => Promise<void> | void;
  }

  let {
    items,
    pending,
    members,
    viewerId,
    viewerIsAdmin = false,
    channelKind,
    channelId = '',
    announce,
    hasMoreBefore,
    loadingOlder,
    aroundId = null,
    viewerLastReadId = null,
    showReadDivider = false,
    receiptsEnabled = false,
    unreadCount = 0,
    onloadolder,
    onjumplatest,
    onretry,
    ondiscard = () => {},
    onreact,
    onedit,
    ondelete,
    onpollvote = () => {},
    onpollclear = () => {},
    onpollclose = () => {},
    onread = () => {},
  }: MessageListProps = $props();

  type Row =
    | { kind: 'day'; key: string; label: string }
    | { kind: 'unread'; key: string }
    | {
        kind: 'message';
        key: string;
        message: MessageDto;
        showHeader: boolean;
        highlight: boolean;
      }
    | { kind: 'seen'; key: string; users: ChannelMemberSummary[] }
    | { kind: 'pending'; key: string; pending: PendingMessage; showHeader: boolean };

  const memberMap = $derived(new Map(members.map((member) => [member.userId, member])));
  const pendingSorted = $derived(
    pending.toSorted((left, right) => left.createdAt - right.createdAt),
  );

  const dividerBeforeId = $derived.by(() => {
    if (!showReadDivider) return null;
    const firstUnread = items.find(
      (message) =>
        !message.deleted &&
        message.authorId !== viewerId &&
        (viewerLastReadId === null || message.id > viewerLastReadId),
    );
    return firstUnread?.id ?? null;
  });

  /** messageId → members whose latest read position is that message. */
  const seenBy = $derived.by(() => {
    const map = new SvelteMap<string, ChannelMemberSummary[]>();
    if (!receiptsEnabled) return map;
    const pointers = read.pointers.get(channelId);
    for (const member of members) {
      if (member.userId === viewerId) continue;
      const pointer = pointers?.get(member.userId) ?? member.lastReadMessageId;
      if (!pointer) continue;
      const list = map.get(pointer) ?? [];
      list.push(member);
      map.set(pointer, list);
    }
    return map;
  });

  const rows = $derived.by(() => {
    const result: Row[] = [];
    let lastDay = '';
    let lastAuthor: string | null = null;
    let lastTime = 0;

    for (const message of items) {
      const currentDay = dayKey(message.createdAt);
      if (currentDay !== lastDay) {
        result.push({
          kind: 'day',
          key: `day-${currentDay}-${result.length}`,
          label: dayLabel(message.createdAt),
        });
        lastDay = currentDay;
        lastAuthor = null;
        lastTime = 0;
      }
      const author = message.authorId ?? 'system';
      const showHeader =
        author !== lastAuthor || message.createdAt - lastTime > 5 * 60_000 || message.deleted;
      if (message.id === dividerBeforeId) {
        result.push({ kind: 'unread', key: `unread-${message.id}` });
      }
      result.push({
        kind: 'message',
        key: message.id,
        message,
        showHeader,
        highlight: aroundId === message.id,
      });
      const seen = seenBy.get(message.id);
      if (seen) result.push({ kind: 'seen', key: `seen-${message.id}`, users: seen });
      lastAuthor = author;
      lastTime = message.createdAt;
    }

    for (const item of pendingSorted) {
      const currentDay = dayKey(item.createdAt);
      if (currentDay !== lastDay) {
        result.push({
          kind: 'day',
          key: `day-${currentDay}-${result.length}`,
          label: dayLabel(item.createdAt),
        });
        lastDay = currentDay;
        lastAuthor = null;
        lastTime = 0;
      }
      const showHeader = item.authorId !== lastAuthor || item.createdAt - lastTime > 5 * 60_000;
      result.push({
        kind: 'pending',
        key: `pending-${item.clientMsgId}`,
        pending: item,
        showHeader,
      });
      lastAuthor = item.authorId;
      lastTime = item.createdAt;
    }

    return result;
  });

  function authorName(authorId: string | null): string {
    if (!authorId) return 'System';
    if (authorId === viewerId) return 'You';
    return memberMap.get(authorId)?.name ?? 'Unknown member';
  }

  function authorAvatar(authorId: string | null): string | null {
    if (!authorId) return null;
    return memberMap.get(authorId)?.avatarUrl ?? null;
  }

  let container = $state<HTMLDivElement | null>(null);
  let atBottom = $state(true);
  let previousCount = 0;
  let scrollSnapshot: { height: number; top: number } | null = null;
  let scrolledAround = '';

  function onScroll(): void {
    const element = container;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    atBottom = distance < 80;
    if (element.scrollTop < 120 && hasMoreBefore && !loadingOlder && !scrollSnapshot) {
      scrollSnapshot = { height: element.scrollHeight, top: element.scrollTop };
      void onloadolder();
    }
  }

  $effect(() => {
    const count = items.length + pending.length;
    const element = container;
    if (!element) {
      previousCount = count;
      return;
    }
    if (count === previousCount) return;
    const wasEmpty = previousCount === 0;
    const snapshot = scrollSnapshot;
    scrollSnapshot = null;
    if (snapshot) {
      const delta = element.scrollHeight - snapshot.height;
      element.scrollTop = snapshot.top + Math.max(0, delta);
    } else if (wasEmpty || atBottom) {
      queueMicrotask(() => {
        if (container) container.scrollTop = container.scrollHeight;
      });
    }
    previousCount = count;
  });

  $effect(() => {
    const targetId = aroundId;
    const count = items.length;
    if (!targetId || count === 0 || scrolledAround === targetId) return;
    const target = document.getElementById(`message-${targetId}`);
    if (!target) return;
    scrolledAround = targetId;
    target.scrollIntoView({ block: 'center' });
  });

  let lastReadSent = '';
  let lastReadChannel = '';

  function maybeMarkRead(): void {
    const latest = items.at(-1)?.id;
    if (!channelId || !latest || !atBottom) return;
    if (
      typeof document === 'undefined' ||
      document.visibilityState !== 'visible' ||
      !document.hasFocus()
    ) {
      return;
    }
    if (lastReadSent === latest) return;
    lastReadSent = latest;
    void onread(latest);
  }

  $effect(() => {
    if (lastReadChannel !== channelId) {
      lastReadChannel = channelId;
      lastReadSent = '';
    }
    // Track the newest message and the scroll position.
    void items.at(-1)?.id;
    void atBottom;
    maybeMarkRead();

    const onActivity = (): void => maybeMarkRead();
    window.addEventListener('focus', onActivity);
    document.addEventListener('visibilitychange', onActivity);
    return () => {
      window.removeEventListener('focus', onActivity);
      document.removeEventListener('visibilitychange', onActivity);
    };
  });

  async function jumpToLatest(): Promise<void> {
    await onjumplatest();
    atBottom = true;
    queueMicrotask(() => {
      if (container) container.scrollTop = container.scrollHeight;
    });
  }

  function loadOlderFromButton(): void {
    const element = container;
    if (!element || loadingOlder) return;
    scrollSnapshot = { height: element.scrollHeight, top: element.scrollTop };
    void onloadolder();
  }
</script>

<div class="relative min-h-0 flex-1">
  <div
    bind:this={container}
    role="log"
    aria-label="Messages"
    aria-live={announce ? 'polite' : 'off'}
    aria-relevant="additions"
    class="h-full overflow-y-auto py-2"
    onscroll={onScroll}
  >
    {#if hasMoreBefore}
      <div class="mb-2 flex justify-center">
        <button
          type="button"
          class="min-h-9 rounded-md border border-border bg-surface px-3 text-sm text-text-muted hover:bg-surface-raised hover:text-text disabled:opacity-60"
          disabled={loadingOlder}
          onclick={loadOlderFromButton}
        >
          {loadingOlder ? 'Loading older messages…' : 'Load older messages'}
        </button>
      </div>
    {/if}

    {#if rows.length === 0}
      <p class="px-3 py-8 text-center text-sm text-text-muted">
        No messages yet. Say hello to start the conversation.
      </p>
    {:else}
      <div>
        {#each rows as row (row.key)}
          {#if row.kind === 'day'}
            <div class="my-2 flex items-center gap-3 px-4" role="separator" aria-label={row.label}>
              <span class="h-px flex-1 border-t border-line"></span>
              <span class="rounded bg-bg px-3 text-xs text-text-muted">{row.label}</span>
              <span class="h-px flex-1 border-t border-line"></span>
            </div>
          {:else if row.kind === 'unread'}
            <div
              class="my-1 flex items-center gap-3 px-4"
              role="separator"
              aria-label="New messages"
              data-testid="unread-divider"
            >
              <span class="h-px flex-1 bg-danger"></span>
              <span class="rounded bg-bg px-3 text-xs font-semibold text-danger">New</span>
              <span class="h-px flex-1 bg-danger"></span>
            </div>
          {:else if row.kind === 'seen'}
            <SeenBy users={row.users} />
          {:else if row.kind === 'message'}
            <MessageItem
              message={row.message}
              authorName={authorName(row.message.authorId)}
              authorAvatar={authorAvatar(row.message.authorId)}
              showHeader={row.showHeader}
              {viewerId}
              {viewerIsAdmin}
              {channelKind}
              {channelId}
              highlight={row.highlight}
              onreact={(emoji) => onreact(row.message.id, emoji)}
              onedit={(body) => onedit(row.message.id, body)}
              ondelete={() => ondelete(row.message.id)}
              onpollvote={(pollId, optionIds) => onpollvote(row.message.id, pollId, optionIds)}
              onpollclear={(pollId) => onpollclear(row.message.id, pollId)}
              onpollclose={(pollId) => onpollclose(row.message.id, pollId)}
            />
          {:else}
            <PendingMessageItem
              pending={row.pending}
              authorName={authorName(row.pending.authorId)}
              authorAvatar={authorAvatar(row.pending.authorId)}
              showHeader={row.showHeader}
              onretry={() => onretry(row.pending.clientMsgId)}
              ondelete={() => ondiscard(row.pending.clientMsgId)}
            />
          {/if}
        {/each}
      </div>
    {/if}
  </div>

  {#if !atBottom}
    <button
      type="button"
      class="absolute bottom-3 left-1/2 flex h-9 -translate-x-1/2 items-center gap-2 rounded-full bg-accent px-4 text-sm font-medium text-accent-text shadow-md hover:bg-accent-hover"
      onclick={() => void jumpToLatest()}
    >
      Jump to latest
      {#if unreadCount > 0}
        <span class="rounded-full bg-accent-text/20 px-1.5 text-xs tabular-nums">
          {unreadCount}
        </span>
      {/if}
    </button>
  {/if}
</div>
