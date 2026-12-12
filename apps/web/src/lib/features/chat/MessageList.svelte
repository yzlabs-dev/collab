<!--
  MessageList: ascending messages with day separators and author/time grouping.
  The container is a `role="log"` live region; announcements can be disabled in
  chat settings. Older pages load on scroll up or from the explicit button,
  and "Jump to latest" appears when the reader is not at the bottom.
-->
<script lang="ts">
  import type { ChannelKind, ChannelMemberSummary, MessageDto } from '@collab/shared';
  import type { PendingMessage } from '$lib/stores/messages.svelte';
  import { dayKey, dayLabel } from './format';
  import MessageItem from './MessageItem.svelte';
  import PendingMessageItem from './PendingMessageItem.svelte';

  export interface MessageListProps {
    items: MessageDto[];
    pending: PendingMessage[];
    members: ChannelMemberSummary[];
    viewerId: string;
    viewerIsAdmin?: boolean;
    channelKind: ChannelKind;
    announce: boolean;
    hasMoreBefore: boolean;
    loadingOlder: boolean;
    aroundId?: string | null;
    onloadolder: () => Promise<void> | void;
    onjumplatest: () => Promise<void> | void;
    onretry: (clientMsgId: string) => void;
    onreact: (messageId: string, emoji: string) => Promise<void> | void;
    onedit: (messageId: string, body: string) => Promise<void> | void;
    ondelete: (messageId: string) => Promise<void> | void;
  }

  let {
    items,
    pending,
    members,
    viewerId,
    viewerIsAdmin = false,
    channelKind,
    announce,
    hasMoreBefore,
    loadingOlder,
    aroundId = null,
    onloadolder,
    onjumplatest,
    onretry,
    onreact,
    onedit,
    ondelete,
  }: MessageListProps = $props();

  type Row =
    | { kind: 'day'; key: string; label: string }
    | {
        kind: 'message';
        key: string;
        message: MessageDto;
        showHeader: boolean;
        highlight: boolean;
      }
    | { kind: 'pending'; key: string; pending: PendingMessage; showHeader: boolean };

  const memberMap = $derived(new Map(members.map((member) => [member.userId, member])));
  const pendingSorted = $derived(
    pending.toSorted((left, right) => left.createdAt - right.createdAt),
  );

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
      result.push({
        kind: 'message',
        key: message.id,
        message,
        showHeader,
        highlight: aroundId === message.id,
      });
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
    class="h-full overflow-y-auto px-1 py-2"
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
      <div class="space-y-1">
        {#each rows as row (row.key)}
          {#if row.kind === 'day'}
            <div class="flex items-center gap-3 px-2 py-3" role="separator" aria-label={row.label}>
              <span class="h-px flex-1 bg-border"></span>
              <span class="text-xs font-medium text-text-muted">{row.label}</span>
              <span class="h-px flex-1 bg-border"></span>
            </div>
          {:else if row.kind === 'message'}
            <MessageItem
              message={row.message}
              authorName={authorName(row.message.authorId)}
              authorAvatar={authorAvatar(row.message.authorId)}
              showHeader={row.showHeader}
              {viewerId}
              {viewerIsAdmin}
              {channelKind}
              highlight={row.highlight}
              onreact={(emoji) => onreact(row.message.id, emoji)}
              onedit={(body) => onedit(row.message.id, body)}
              ondelete={() => ondelete(row.message.id)}
            />
          {:else}
            <PendingMessageItem
              pending={row.pending}
              authorName={authorName(row.pending.authorId)}
              authorAvatar={authorAvatar(row.pending.authorId)}
              showHeader={row.showHeader}
              onretry={() => onretry(row.pending.clientMsgId)}
            />
          {/if}
        {/each}
      </div>
    {/if}
  </div>

  {#if !atBottom}
    <button
      type="button"
      class="absolute right-3 bottom-3 min-h-10 rounded-full border border-border bg-surface-raised px-4 text-sm font-medium text-text shadow-md hover:bg-surface"
      onclick={() => void jumpToLatest()}
    >
      Jump to latest
    </button>
  {/if}
</div>
