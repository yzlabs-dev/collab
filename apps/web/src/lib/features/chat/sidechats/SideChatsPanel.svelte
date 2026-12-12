<!--
  SideChatsPanel: lists a task/milestone/document's side chats and creates a
  new one. Archived side chats stay hidden until "Show archived" is checked.
  New side chats default to the parent title; multiple are allowed.
-->
<script lang="ts">
  import type { ChannelDto, ChannelParentType } from '@collab/shared';
  import Button from '$lib/components/ui/Button.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { channels } from '$lib/stores/channels.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { goto } from '$app/navigation';
  import { MessageSquare } from 'lucide-svelte';
  import { channelDisplayName } from '../format';
  import { sideChatsApi } from './api';

  export interface SideChatsPanelProps {
    parentType: ChannelParentType;
    parentId: string;
    parentTitle?: string;
    readOnly?: boolean;
  }

  let { parentType, parentId, parentTitle = '', readOnly = false }: SideChatsPanelProps = $props();

  const viewerId = $derived(session.user?.id ?? '');
  let items = $state<ChannelDto[]>([]);
  let loading = $state(true);
  let error = $state('');
  let createError = $state('');
  let creating = $state(false);
  let showArchived = $state(false);
  let loadedKey = '';

  const archivedCount = $derived(items.filter((item) => item.archivedAt !== null).length);
  const visibleItems = $derived(
    items.filter((item) => item.archivedAt === null || showArchived).toSorted(compare),
  );

  function compare(left: ChannelDto, right: ChannelDto): number {
    if ((left.archivedAt === null) !== (right.archivedAt === null)) {
      return left.archivedAt === null ? -1 : 1;
    }
    return (left.name ?? '').localeCompare(right.name ?? '');
  }

  $effect(() => {
    const key = `${parentType}:${parentId}`;
    if (loadedKey === key) return;
    loadedKey = key;
    void load();
  });

  async function load(): Promise<void> {
    loading = true;
    error = '';
    createError = '';
    try {
      const next = await sideChatsApi.listForParent(parentType, parentId);
      items = next;
      if (next.every((item) => item.archivedAt !== null)) showArchived = true;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load side chats.';
    } finally {
      loading = false;
    }
  }

  async function create(): Promise<void> {
    if (creating || readOnly) return;
    creating = true;
    createError = '';
    try {
      const created = await sideChatsApi.create({ parentType, parentId });
      channels.upsert(created);
      await goto(`/chat/${encodeURIComponent(created.id)}`);
    } catch (cause) {
      createError = cause instanceof Error ? cause.message : 'Could not create a side chat.';
    } finally {
      creating = false;
    }
  }
</script>

<div class="space-y-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <Button onclick={() => void create()} loading={creating} disabled={readOnly}>
      New side chat
    </Button>
    {#if archivedCount > 0}
      <label class="flex min-h-11 items-center gap-2 text-sm text-text-muted">
        <input type="checkbox" class="size-4 accent-accent" bind:checked={showArchived} />
        Show archived ({archivedCount})
      </label>
    {/if}
  </div>

  {#if createError}
    <p role="alert" class="text-sm text-danger">{createError}</p>
  {/if}

  {#if loading}
    <div role="status" aria-busy="true" aria-label="Loading side chats" class="space-y-2">
      <Skeleton class="h-10 w-full" />
      <Skeleton class="h-10 w-3/4" />
    </div>
  {:else if error}
    <div role="alert" class="space-y-2 rounded-md border border-danger p-3 text-sm">
      <p>{error}</p>
      <Button variant="secondary" onclick={() => void load()}>Try again</Button>
    </div>
  {:else if visibleItems.length === 0}
    <p class="rounded-md border border-border bg-surface p-3 text-sm text-text-muted">
      No side chats yet.
      {#if parentTitle}
        Start one to discuss “{parentTitle}” with the people who can see it.
      {:else}
        Start one with the people who can see this item.
      {/if}
    </p>
  {:else}
    <ul class="list-none space-y-1 p-0" aria-label="Side chats">
      {#each visibleItems as channel (channel.id)}
        <li>
          <a
            href={`/chat/${encodeURIComponent(channel.id)}`}
            class="flex min-h-11 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm text-text hover:bg-surface-raised"
          >
            <MessageSquare size={16} aria-hidden="true" class="shrink-0 text-text-muted" />
            <span class="min-w-0 flex-1 truncate">
              {channelDisplayName(channel, viewerId)}
            </span>
            {#if channel.archivedAt !== null}
              <span class="text-xs text-warning">Archived</span>
            {/if}
            {#if channel.unreadCount > 0}
              <span class="text-xs text-text-muted">{channel.unreadCount} unread</span>
            {/if}
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</div>
