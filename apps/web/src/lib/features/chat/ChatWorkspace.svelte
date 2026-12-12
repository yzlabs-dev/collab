<!--
  ChatWorkspace: channel sidebar plus conversation. Used by /chat,
  /chat/[channelId] and the project chat tab. Starts the singleton socket and
  shows an offline banner when the connection has been down for 10 seconds.
-->
<script lang="ts">
  import type { ChannelDto } from '@collab/shared';
  import Button from '$lib/components/ui/Button.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import OfflineBanner from '$lib/features/pwa/OfflineBanner.svelte';
  import { connectivity } from '$lib/features/pwa/connectivity.svelte';
  import { channels } from '$lib/stores/channels.svelte';
  import { channelDisplayName } from './format';
  import { session } from '$lib/stores/session.svelte';
  import { ws } from '$lib/ws/client';
  import { resolve } from '$app/paths';
  import { goto } from '$app/navigation';
  import { MessageSquare } from 'lucide-svelte';
  import { onDestroy, onMount } from 'svelte';
  import BrowseChannelsDialog from './BrowseChannelsDialog.svelte';
  import ChannelList from './ChannelList.svelte';
  import Conversation from './Conversation.svelte';
  import NewChannelDialog from './NewChannelDialog.svelte';
  import NewDmDialog from './NewDmDialog.svelte';
  import { applyChatTitleBadge, chatUnreadTotal } from './read/badges';
  import { startChatRealtime } from './realtime';

  export interface ChatWorkspaceProps {
    scope?: 'all' | 'project';
    projectId?: string;
    selectedId?: string;
    around?: string | null;
    readOnlyReason?: string;
  }

  let {
    scope = 'all',
    projectId,
    selectedId = '',
    around = null,
    readOnlyReason = '',
  }: ChatWorkspaceProps = $props();

  const viewerId = $derived(session.user?.id ?? '');
  const viewerIsAdmin = $derived(session.user?.role === 'admin');
  const selectedChannel = $derived(channels.get(selectedId) ?? null);

  let browseOpen = $state(false);
  let newChannelOpen = $state(false);
  let newDmOpen = $state(false);
  let offline = $state(false);
  let connectionError = $state('');
  let offlineTimer: ReturnType<typeof setTimeout> | null = null;
  let resolving = $state(false);
  let resolvingId = '';

  $effect(() => {
    applyChatTitleBadge(chatUnreadTotal(channels.items));
  });

  onDestroy(() => applyChatTitleBadge(0));

  onMount(() => {
    startChatRealtime();
    // A project chat must fetch its project channels even when the workspace
    // list was loaded earlier in the same session.
    void channels.load(Boolean(projectId), projectId ?? undefined);

    const onState = ({ state }: { state: string }): void => {
      if (state === 'open' || state === 'idle') {
        clearOfflineTimer();
        offline = false;
        return;
      }
      if (offlineTimer === null) {
        offlineTimer = setTimeout(() => {
          offline = true;
        }, 10_000);
      }
    };
    const offState = ws.on('state', onState);
    onState({ state: ws.state });
    const offError = ws.on('protocolError', ({ message }) => {
      connectionError = message;
    });
    const offRevoked = ws.on('sessionRevoked', () => {
      connectionError = 'Your session ended. Sign in again to keep chatting.';
    });
    return () => {
      offState();
      offError();
      offRevoked();
      clearOfflineTimer();
    };
  });

  function clearOfflineTimer(): void {
    if (offlineTimer !== null) {
      clearTimeout(offlineTimer);
      offlineTimer = null;
    }
  }

  $effect(() => {
    if (!selectedId || channels.loading) return;
    if (channels.get(selectedId)) return;
    if (resolvingId === selectedId) return;
    resolvingId = selectedId;
    resolving = true;
    void channels.refreshChannel(selectedId).finally(() => {
      resolving = false;
    });
  });

  function hrefFor(channel: ChannelDto): string {
    if (scope === 'project' && projectId) {
      return `${resolve('/(app)/projects/[id]/chat', { id: projectId })}?channel=${channel.id}`;
    }
    return `/chat/${encodeURIComponent(channel.id)}`;
  }

  function openChannel(channel: ChannelDto): void {
    channels.upsert(channel);
    void goto(hrefFor(channel));
  }

  function channelNotFound(): boolean {
    return Boolean(selectedId) && !selectedChannel && !channels.loading && !resolving;
  }
</script>

<div class="space-y-3">
  {#if offline && connectivity.online}
    <OfflineBanner message="You are offline. Messages will send when the connection returns." />
  {/if}
  {#if connectionError}
    <p role="alert" class="rounded-md border border-danger bg-surface-raised px-3 py-2 text-sm">
      {connectionError}
    </p>
  {/if}

  <div class="grid min-h-[30rem] gap-3 md:h-[calc(100dvh-9rem)] md:grid-cols-[18rem_minmax(0,1fr)]">
    {#if channels.error}
      <div role="alert" class="rounded-md border border-danger p-3 text-sm">
        <p>{channels.error}</p>
        <Button variant="secondary" class="mt-2" onclick={() => void channels.refresh()}>
          Try again
        </Button>
      </div>
    {:else if channels.loading && channels.items.length === 0}
      <div role="status" aria-busy="true" aria-label="Loading channels" class="space-y-2">
        <Skeleton class="h-10 w-full" />
        <Skeleton class="h-10 w-5/6" />
        <Skeleton class="h-10 w-4/6" />
      </div>
    {:else}
      <ChannelList
        channels={channels.items}
        {viewerId}
        {selectedId}
        {scope}
        {projectId}
        {hrefFor}
        onBrowse={scope === 'all' ? () => (browseOpen = true) : undefined}
        onNewChannel={() => (newChannelOpen = true)}
        onNewDm={() => (newDmOpen = true)}
      />
    {/if}

    <div class="min-h-0">
      {#if selectedChannel}
        <Conversation
          channel={selectedChannel}
          {viewerId}
          {viewerIsAdmin}
          {around}
          {readOnlyReason}
        />
      {:else if selectedId && (channels.loading || resolving)}
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading conversation"
          class="h-full space-y-3"
        >
          <Skeleton class="h-14 w-full" />
          <Skeleton class="h-24 w-full" />
          <Skeleton class="h-24 w-full" />
        </div>
      {:else if channelNotFound()}
        <EmptyState
          title="Channel not found"
          description="This channel may not exist, or you are not a member."
        >
          {#snippet icon()}<MessageSquare size={28} aria-hidden="true" />{/snippet}
          {#snippet action()}
            <a
              href={resolve('/(app)/chat')}
              class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-surface-raised"
            >
              Back to chat
            </a>
          {/snippet}
        </EmptyState>
      {:else}
        <EmptyState
          title="Select a conversation"
          description="Choose a channel or direct message to start reading."
        >
          {#snippet icon()}<MessageSquare size={28} aria-hidden="true" />{/snippet}
          {#snippet action()}
            <Button onclick={() => (newDmOpen = true)}>New direct message</Button>
          {/snippet}
        </EmptyState>
      {/if}
    </div>
  </div>
</div>

<BrowseChannelsDialog bind:open={browseOpen} {viewerId} onjoined={openChannel} />
<NewChannelDialog bind:open={newChannelOpen} {scope} {projectId} oncreated={openChannel} />
<NewDmDialog bind:open={newDmOpen} {viewerId} oncreated={openChannel} />

{#if selectedChannel}
  <span class="sr-only">
    Conversation with {channelDisplayName(selectedChannel, viewerId)}
  </span>
{/if}
