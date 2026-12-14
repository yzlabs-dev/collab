<!--
  HomeUnreadChat: fills the Home "Unread chat" slot with the channels that have
  the most unread activity. Unread counters come from GET /channels and are
  refreshed live by `unread.updated`. Display is capped at 99+.
-->
<script lang="ts">
  import { channels } from '$lib/stores/channels.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';
  import { channelDisplayName, unreadLabel } from './format';

  const viewerId = $derived(session.user?.id ?? '');
  const unread = $derived(
    channels.items
      .filter((channel) => channel.unreadCount > 0 && channel.archivedAt === null)
      .toSorted(
        (left, right) =>
          right.mentionCount - left.mentionCount || right.unreadCount - left.unreadCount,
      )
      .slice(0, 5),
  );

  onMount(() => {
    void channels.load();
  });
</script>

{#if channels.loading && channels.items.length === 0}
  <p aria-busy="true" class="text-sm text-text-muted">Loading unread chat…</p>
{:else if channels.error}
  <p role="alert" class="text-sm text-danger">{channels.error}</p>
{:else if unread.length === 0}
  <p class="text-sm text-text-muted">You’re all caught up.</p>
{:else}
  <ul class="list-none divide-y divide-border p-0">
    {#each unread as channel (channel.id)}
      <li>
        <a
          href={resolve('/(app)/chat/[channelId]', { channelId: channel.id })}
          class="flex min-h-10 items-center gap-2 py-1 text-sm hover:text-accent-fg"
        >
          <span class="min-w-0 flex-1 truncate">
            {channel.kind === 'dm' ? '' : '#'}{channelDisplayName(channel, viewerId)}
          </span>
          {#if channel.mentionCount > 0}
            <span class="sr-only">
              {channel.mentionCount}
              {channel.mentionCount === 1 ? 'mention' : 'mentions'}
            </span>
            <span
              aria-hidden="true"
              class="rounded-full bg-danger px-1.5 py-0.5 text-xs font-semibold text-text-inverse"
            >
              {unreadLabel(channel.mentionCount)}
            </span>
          {/if}
          <span class="sr-only">
            {channel.unreadCount} unread
            {channel.unreadCount === 1 ? 'message' : 'messages'}
          </span>
          <span
            aria-hidden="true"
            class="rounded-full bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-text"
          >
            {unreadLabel(channel.unreadCount)}
          </span>
        </a>
      </li>
    {/each}
  </ul>
{/if}
