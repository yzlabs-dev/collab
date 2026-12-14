<!--
  ChatWorkspace: channel sidebar plus conversation. Used by /chat,
  /chat/[channelId] and the project chat tab. Desktop shows both panes; mobile
  uses the router (list route vs conversation route) and the shell's immersive
  chrome for the conversation.
-->
<script lang="ts">
  import type { ChannelDto } from '@collab/shared';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { connectivity } from '$lib/features/pwa/connectivity.svelte';
  import { channels } from '$lib/stores/channels.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { ws } from '$lib/ws/client';
  import { resolve } from '$app/paths';
  import { goto } from '$app/navigation';
  import { MessageSquare, Plus } from 'lucide-svelte';
  import { onDestroy, onMount } from 'svelte';
  import BrowseChannelsDialog from './BrowseChannelsDialog.svelte';
  import ChannelList from './ChannelList.svelte';
  import Conversation from './Conversation.svelte';
  import NewChannelDialog from './NewChannelDialog.svelte';
  import NewDmDialog from './NewDmDialog.svelte';
  import { chatApi } from './api';
  import { channelDisplayName } from './format';
  import { applyChatTitleBadge, chatUnreadTotal } from './read/badges';
  import { read } from './read/store.svelte';
  import { startChatRealtime } from './realtime';
  import { shellChrome } from '$lib/features/shell/shell-chrome.svelte';
  import { cx } from '$lib/utils/classes';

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

  const WIDTH_KEY = 'chat.sidebarWidth';
  const MIN_WIDTH = 220;
  const MAX_WIDTH = 360;

  const viewerId = $derived(session.user?.id ?? '');
  const viewerIsAdmin = $derived(session.user?.role === 'admin');
  const selectedChannel = $derived(channels.get(selectedId) ?? null);
  const baseHref = $derived(
    scope === 'project' && projectId
      ? resolve('/(app)/projects/[id]/chat', { id: projectId })
      : resolve('/chat'),
  );
  const mobileTitle = $derived(
    selectedChannel ? channelDisplayName(selectedChannel, viewerId) : 'Chat',
  );

  let browseOpen = $state(false);
  let newChannelOpen = $state(false);
  let newDmOpen = $state(false);
  let newMessageOpen = $state(false);
  let offline = $state(false);
  let connectionError = $state('');
  let mutationNotice = $state('');
  let offlineTimer: ReturnType<typeof setTimeout> | null = null;
  let resolving = $state(false);
  let resolveId = '';
  let resolveAttempts = 0;

  let desktop = $state(false);
  let sidebarWidth = $state(260);
  let sidebarCollapsed = $state(false);
  let resizing = $state(false);
  let resizeStartX = 0;
  let resizeStartWidth = 260;

  $effect(() => {
    applyChatTitleBadge(chatUnreadTotal(channels.items));
  });

  $effect(() => {
    if (selectedId) {
      try {
        localStorage.setItem('chat.last', selectedId);
      } catch {
        // The last-channel convenience is optional.
      }
    }
  });

  $effect(() => {
    const title = mobileTitle;
    shellChrome.set({
      title,
      backHref: baseHref,
      immersive: !desktop && Boolean(selectedId),
      ...(selectedId ? {} : { actions: mobileNewAction }),
    });
    return () => shellChrome.reset();
  });

  onDestroy(() => {
    applyChatTitleBadge(0);
    shellChrome.reset();
  });

  onMount(() => {
    startChatRealtime();
    // A project chat must fetch its project channels even when the workspace
    // list was loaded earlier in the same session.
    void channels.load(Boolean(projectId), projectId ?? undefined);

    try {
      const stored = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(stored) && stored >= MIN_WIDTH && stored <= MAX_WIDTH) {
        sidebarWidth = stored;
      }
    } catch {
      // Width persistence is optional.
    }

    const media = window.matchMedia('(min-width: 1024px)');
    desktop = media.matches;
    const onChange = (event: MediaQueryListEvent): void => {
      desktop = event.matches;
    };
    media.addEventListener('change', onChange);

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
      media.removeEventListener('change', onChange);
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

  // Desktop /chat opens the last visited channel, else #general, else the first.
  let autoOpened = '';
  $effect(() => {
    if (!desktop || selectedId || channels.loading || channels.items.length === 0) return;
    const key = channels.items.map((channel) => channel.id).join(',');
    if (autoOpened === key) return;
    autoOpened = key;
    let lastId: string | null;
    try {
      lastId = localStorage.getItem('chat.last');
    } catch {
      lastId = null;
    }
    const target =
      (lastId ? channels.get(lastId) : undefined) ??
      channels.items.find(
        (channel) => channel.kind === 'workspace' && channel.name === 'general',
      ) ??
      channels.items.find((channel) => channel.archivedAt === null) ??
      channels.items[0];
    if (target) void goto(hrefFor(target), { replaceState: true });
  });

  // A direct link to a freshly created channel may arrive before the channel
  // list request returns; fetch it independently and retry briefly.
  $effect(() => {
    if (!selectedId) {
      resolveId = '';
      resolveAttempts = 0;
      return;
    }
    if (channels.get(selectedId)) return;
    if (resolveId !== selectedId) {
      resolveId = selectedId;
      resolveAttempts = 0;
    }
    if (resolving || resolveAttempts >= 2) return;
    resolveAttempts += 1;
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

  async function markRead(channel: ChannelDto): Promise<void> {
    if (!channel.lastMessageId) return;
    mutationNotice = '';
    await read.markRead(channel.id, channel.lastMessageId, viewerId);
    channels.applyUnread(channel.id, 0, 0);
  }

  async function leaveChannel(channel: ChannelDto): Promise<void> {
    mutationNotice = '';
    try {
      await chatApi.leaveChannel(channel.id);
      channels.remove(channel.id);
      if (channel.id === selectedId) await goto(baseHref);
    } catch (cause) {
      mutationNotice = cause instanceof Error ? cause.message : 'Could not leave the channel.';
    }
  }

  async function toggleArchive(channel: ChannelDto): Promise<void> {
    mutationNotice = '';
    try {
      const updated = await chatApi.updateChannel(channel.id, {
        archived: channel.archivedAt === null,
      });
      channels.upsert(updated);
    } catch (cause) {
      mutationNotice =
        cause instanceof Error ? cause.message : 'Could not change the archive state.';
    }
  }

  function startResize(event: PointerEvent): void {
    if (!desktop) return;
    event.preventDefault();
    resizing = true;
    resizeStartX = event.clientX;
    resizeStartWidth = sidebarWidth;
    window.addEventListener('pointermove', moveResize);
    window.addEventListener('pointerup', stopResize, { once: true });
  }

  function moveResize(event: PointerEvent): void {
    if (!resizing) return;
    sidebarWidth = Math.min(
      MAX_WIDTH,
      Math.max(MIN_WIDTH, resizeStartWidth + event.clientX - resizeStartX),
    );
  }

  function stopResize(): void {
    if (!resizing) return;
    resizing = false;
    window.removeEventListener('pointermove', moveResize);
    try {
      localStorage.setItem(WIDTH_KEY, String(sidebarWidth));
    } catch {
      // Width persistence is optional.
    }
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    const typing =
      target?.isContentEditable ||
      target?.tagName === 'INPUT' ||
      target?.tagName === 'TEXTAREA' ||
      target?.tagName === 'SELECT';
    if (typing || !desktop) return;
    if (event.key === '[') {
      event.preventDefault();
      sidebarCollapsed = true;
    } else if (event.key === ']') {
      event.preventDefault();
      sidebarCollapsed = false;
    }
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#snippet mobileNewAction()}
  <IconButton label="New conversation" onclick={() => (newMessageOpen = true)}>
    <Plus size={20} aria-hidden="true" />
  </IconButton>
{/snippet}

<div
  class={cx(
    'flex min-h-0 flex-col',
    scope === 'project' ? 'h-[calc(100dvh-14rem)] min-h-[28rem]' : 'h-full',
  )}
>
  {#if offline && connectivity.online}
    <div
      role="status"
      class="flex h-8 shrink-0 items-center justify-center border-b border-warning/30 bg-warning/15 px-4 text-xs text-warning"
    >
      You are offline. Messages will send when the connection returns.
    </div>
  {/if}
  {#if connectionError}
    <p role="alert" class="shrink-0 border-b border-line px-4 py-1.5 text-sm text-danger">
      {connectionError}
    </p>
  {/if}
  {#if mutationNotice}
    <p role="alert" class="shrink-0 border-b border-line px-4 py-1.5 text-sm text-danger">
      {mutationNotice}
    </p>
  {/if}

  <div class="flex min-h-0 flex-1">
    {#if desktop ? !sidebarCollapsed : !selectedId}
      <div
        class="flex min-h-0 shrink-0 flex-col"
        class:w-full={!desktop}
        style={desktop ? `width:${sidebarWidth}px` : undefined}
      >
        {#if channels.error}
          <div role="alert" class="p-3 text-sm">
            <p>{channels.error}</p>
            <Button variant="secondary" class="mt-2" onclick={() => void channels.refresh()}>
              Try again
            </Button>
          </div>
        {:else if channels.loading && channels.items.length === 0}
          <div role="status" aria-busy="true" aria-label="Loading channels" class="space-y-2 p-3">
            <Skeleton class="h-8 w-full" />
            <Skeleton class="h-8 w-5/6" />
            <Skeleton class="h-8 w-4/6" />
          </div>
        {:else}
          <ChannelList
            channels={channels.items}
            {viewerId}
            {selectedId}
            {scope}
            {projectId}
            {hrefFor}
            {desktop}
            onBrowse={scope === 'all' ? () => (browseOpen = true) : undefined}
            onNewChannel={() => (newChannelOpen = true)}
            onNewDm={() => (newDmOpen = true)}
            onMarkRead={(channel) => void markRead(channel)}
            onLeave={(channel) => void leaveChannel(channel)}
            onArchive={(channel) => void toggleArchive(channel)}
          />
        {/if}
      </div>

      {#if desktop && !sidebarCollapsed}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          role="separator"
          tabindex="0"
          aria-orientation="vertical"
          aria-label="Resize channel list"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          aria-valuenow={sidebarWidth}
          class="hidden w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-accent/40 focus-visible:bg-accent/40 lg:block"
          onpointerdown={startResize}
          onkeydown={(event) => {
            if (event.key === 'ArrowLeft') sidebarWidth = Math.max(MIN_WIDTH, sidebarWidth - 16);
            if (event.key === 'ArrowRight') sidebarWidth = Math.min(MAX_WIDTH, sidebarWidth + 16);
          }}
        ></div>
      {/if}
    {/if}

    {#if desktop || selectedId}
      <div class="min-h-0 min-w-0 flex-1">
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
            class="h-full space-y-3 p-3"
          >
            <Skeleton class="h-12 w-full" />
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
              <Button href={baseHref} variant="secondary" size="sm">Back to chat</Button>
            {/snippet}
          </EmptyState>
        {:else if channels.items.length === 0 && !channels.loading}
          <EmptyState
            title="No conversations"
            description="Create a channel or start a direct message to begin."
          >
            {#snippet icon()}<MessageSquare size={28} aria-hidden="true" />{/snippet}
            {#snippet action()}
              <Button onclick={() => (newDmOpen = true)}>New direct message</Button>
            {/snippet}
          </EmptyState>
        {:else}
          <div role="status" aria-busy="true" aria-label="Opening conversation" class="h-full">
            <Skeleton class="h-full w-full rounded-none" />
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<Dialog bind:open={newMessageOpen} title="New conversation">
  <div class="flex flex-col gap-2">
    <Button
      variant="secondary"
      onclick={() => {
        newMessageOpen = false;
        newDmOpen = true;
      }}
    >
      New message
    </Button>
    <Button
      variant="secondary"
      onclick={() => {
        newMessageOpen = false;
        newChannelOpen = true;
      }}
    >
      New channel
    </Button>
    {#if scope === 'all'}
      <Button
        variant="secondary"
        onclick={() => {
          newMessageOpen = false;
          browseOpen = true;
        }}
      >
        Browse channels
      </Button>
    {/if}
  </div>
</Dialog>

<BrowseChannelsDialog bind:open={browseOpen} {viewerId} onjoined={openChannel} />
<NewChannelDialog bind:open={newChannelOpen} {scope} {projectId} oncreated={openChannel} />
<NewDmDialog bind:open={newDmOpen} {viewerId} oncreated={openChannel} />

{#if selectedChannel}
  <span class="sr-only">
    Conversation with {channelDisplayName(selectedChannel, viewerId)}
  </span>
{/if}
