<!--
  Conversation: channel header, message list and composer. Data comes from the
  messages store (REST history plus live WS frames).
-->
<script lang="ts">
  import type { ChannelDto } from '@collab/shared';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import { shellChrome } from '$lib/features/shell/shell-chrome.svelte';
  import { channels } from '$lib/stores/channels.svelte';
  import { messages, ThreadState } from '$lib/stores/messages.svelte';
  import { beforeNavigate, goto } from '$app/navigation';
  import { channelDisplayName } from './format';
  import { sideChatsApi } from './sidechats/api';
  import { chatDrafts } from './drafts.svelte';
  import Composer from './Composer.svelte';
  import MessageList from './MessageList.svelte';
  import PresenceDot from './presence/PresenceDot.svelte';
  import { read } from './read/store.svelte';
  import { chatSettings } from './settings.svelte';
  import TypingIndicator from './typing/TypingIndicator.svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { onDestroy } from 'svelte';
  import { Ellipsis, Hash, Search, Upload, Users } from 'lucide-svelte';
  import type { SendAttachments } from './attachments/types';

  export interface ConversationProps {
    channel: ChannelDto;
    viewerId: string;
    viewerIsAdmin?: boolean;
    around?: string | null;
    readOnlyReason?: string;
  }

  let {
    channel,
    viewerId,
    viewerIsAdmin = false,
    around = null,
    readOnlyReason = '',
  }: ConversationProps = $props();

  // Reading the map is safe in a derivation; creating the thread happens in the
  // effect below because that mutates the store's reactive map.
  const blankThread = new ThreadState();
  const thread = $derived(messages.threads.get(channel.id) ?? blankThread);
  const name = $derived(channelDisplayName(channel, viewerId));
  const disabledReason = $derived(
    channel.archivedAt !== null
      ? 'This channel is archived. Messaging is disabled until it is unarchived.'
      : readOnlyReason,
  );

  let membersOpen = $state(false);
  let renameOpen = $state(false);
  let deleteOpen = $state(false);
  let searchOpen = $state(false);
  let searchQuery = $state('');
  let renameName = $state('');
  let mutationError = $state('');
  let mutating = $state(false);
  let loadedKey = '';
  const failedSeen = new SvelteSet<string>();
  const canManage = $derived(
    channel.kind === 'side' && (viewerIsAdmin || channel.createdBy === viewerId),
  );

  let dividerChannel = '';
  let dividerReadId = $state<string | null>(null);
  let dividerUnread = $state(0);
  let draggingFiles = $state(false);
  let composer = $state<{ addFiles(files: Iterable<File>): void } | null>(null);

  function hasFiles(event: DragEvent): boolean {
    return Boolean(event.dataTransfer?.types.includes('Files'));
  }

  function onPaneDragOver(event: DragEvent): void {
    if (disabledReason || !hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    draggingFiles = true;
  }

  function onPaneDragLeave(event: DragEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && (event.currentTarget as Node).contains(next)) return;
    draggingFiles = false;
  }

  function onPaneDrop(event: DragEvent): void {
    event.preventDefault();
    draggingFiles = false;
    if (disabledReason) return;
    composer?.addFiles(event.dataTransfer?.files ?? []);
  }

  /** Keep the composer above the on-screen keyboard. */
  function fitVisualViewport(node: HTMLElement): { destroy(): void } {
    const viewport = window.visualViewport;
    if (!viewport) return { destroy() {} };
    const apply = (): void => {
      // Only override the flex height while a software keyboard shrinks the
      // visual viewport; otherwise h-full already fits the app shell.
      if (viewport.height < window.innerHeight - 80) {
        const top = node.getBoundingClientRect().top;
        node.style.height = `${Math.max(0, viewport.height - top)}px`;
      } else {
        node.style.height = '';
      }
    };
    apply();
    viewport.addEventListener('resize', apply);
    return {
      destroy() {
        viewport.removeEventListener('resize', apply);
      },
    };
  }
  const receiptsEnabled = $derived(channel.kind === 'dm' || channel.members.length <= 10);

  const searchResults = $derived.by(() => {
    const term = searchQuery.trim().toLowerCase();
    if (term.length < 2) return [];
    return thread.items
      .filter((message) => message.body.toLowerCase().includes(term))
      .slice(-20)
      .toReversed();
  });

  $effect(() => {
    const actions = mobileActions;
    shellChrome.set({ actions });
    return () => {
      if (shellChrome.actions === actions) shellChrome.actions = null;
    };
  });

  beforeNavigate(() => {
    if (shellChrome.actions) shellChrome.actions = null;
  });

  onDestroy(() => {
    shellChrome.actions = null;
  });

  $effect(() => {
    if (dividerChannel === channel.id) return;
    dividerChannel = channel.id;
    dividerReadId =
      channel.members.find((member) => member.userId === viewerId)?.lastReadMessageId ?? null;
    dividerUnread = channel.unreadCount;
    read.hydrate(channel);
  });

  $effect(() => {
    messages.thread(channel.id);
    const key = `${channel.id}:${around ?? ''}`;
    if (loadedKey === key) return;
    loadedKey = key;
    void messages.loadInitial(channel.id, around);
  });

  $effect(() => {
    for (const pending of thread.pending) {
      if (pending.status === 'failed' && !failedSeen.has(pending.clientMsgId)) {
        failedSeen.add(pending.clientMsgId);
        if (!chatDrafts.get(channel.id)) chatDrafts.set(channel.id, pending.body);
      } else if (pending.status === 'pending' && failedSeen.has(pending.clientMsgId)) {
        failedSeen.delete(pending.clientMsgId);
        if (chatDrafts.get(channel.id) === pending.body) chatDrafts.clear(channel.id);
      }
    }
  });

  function send(body: string, attachments: SendAttachments): void {
    messages.send(channel.id, body, viewerId, attachments);
  }

  function menuItems(): { label: string; onSelect: () => void }[] {
    return [
      {
        label: 'Rename',
        onSelect: () => {
          renameName = channel.name ?? '';
          mutationError = '';
          renameOpen = true;
        },
      },
      {
        label: channel.archivedAt === null ? 'Archive' : 'Unarchive',
        onSelect: () => void toggleArchive(),
      },
      {
        label: 'Delete',
        onSelect: () => {
          mutationError = '';
          deleteOpen = true;
        },
      },
    ];
  }

  async function rename(): Promise<void> {
    const name = renameName.trim();
    if (!name || mutating) return;
    mutating = true;
    mutationError = '';
    try {
      const updated = await sideChatsApi.update(channel.id, { name });
      channels.upsert(updated);
      renameOpen = false;
    } catch (cause) {
      mutationError = cause instanceof Error ? cause.message : 'Could not rename this side chat.';
    } finally {
      mutating = false;
    }
  }

  async function toggleArchive(): Promise<void> {
    if (mutating) return;
    mutating = true;
    mutationError = '';
    try {
      const updated = await sideChatsApi.update(channel.id, {
        archived: channel.archivedAt === null,
      });
      channels.upsert(updated);
    } catch (cause) {
      mutationError =
        cause instanceof Error ? cause.message : 'Could not change the archive state.';
    } finally {
      mutating = false;
    }
  }

  async function remove(): Promise<void> {
    if (mutating) return;
    mutating = true;
    mutationError = '';
    try {
      await sideChatsApi.remove(channel.id);
      channels.remove(channel.id);
      deleteOpen = false;
      await goto('/chat');
    } catch (cause) {
      mutationError = cause instanceof Error ? cause.message : 'Could not delete this side chat.';
    } finally {
      mutating = false;
    }
  }
</script>

<section
  class="relative flex h-full min-h-0 flex-col bg-bg"
  aria-label={name}
  use:fitVisualViewport
  ondragover={onPaneDragOver}
  ondragleave={onPaneDragLeave}
  ondrop={onPaneDrop}
>
  <header class="hidden h-12 shrink-0 items-center gap-2 border-b border-line px-4 lg:flex">
    <h1 class="flex min-w-0 items-center gap-1.5 text-base font-semibold text-text">
      {#if channel.kind === 'dm' || channel.kind === 'side'}
        <Avatar
          name={channel.members.find((member) => member.userId !== viewerId)?.name ?? name}
          src={channel.members.find((member) => member.userId !== viewerId)?.avatarUrl ?? null}
          size={20}
        />
      {:else}
        <Hash size={18} aria-hidden="true" class="text-text-subtle" />
      {/if}
      <span class="truncate">{name}</span>
    </h1>
    {#if channel.archivedAt !== null}
      <span class="rounded-full bg-warning/15 px-2 py-0.5 text-xs text-warning">Archived</span>
    {/if}
    {#if channel.topic}
      <p class="min-w-0 truncate text-sm text-text-muted">{channel.topic}</p>
    {/if}
    <div class="ml-auto flex shrink-0 items-center gap-1">
      <button
        type="button"
        onclick={() => (membersOpen = true)}
        class="flex h-8 items-center gap-1.5 rounded-md px-1.5 text-xs text-text-muted hover:bg-surface-hover hover:text-text"
      >
        <span class="flex -space-x-1.5" aria-hidden="true">
          {#each channel.members.slice(0, 3) as member (member.userId)}
            <span class="rounded-full ring-2 ring-bg">
              <Avatar name={member.name} src={member.avatarUrl} size={20} />
            </span>
          {/each}
        </span>
        <span aria-hidden="true">{channel.members.length}</span>
        <span class="sr-only">
          {channel.members.length}
          {channel.members.length === 1 ? 'member' : 'members'}
        </span>
      </button>
      <IconButton label="Search this channel" onclick={() => (searchOpen = true)}>
        <Search size={18} aria-hidden="true" />
      </IconButton>
      {#if canManage}
        <DropdownMenu
          label="Side chat actions"
          triggerLabel={`Actions for ${name}`}
          items={menuItems()}
          triggerClass="size-8 border-0 bg-transparent p-0 hover:bg-surface-hover"
        >
          {#snippet trigger()}
            <Ellipsis size={18} aria-hidden="true" />
          {/snippet}
        </DropdownMenu>
      {/if}
    </div>
  </header>

  {#if mutationError}
    <p role="alert" class="border-b border-border px-3 py-2 text-sm text-danger">
      {mutationError}
    </p>
  {/if}

  {#if thread.error}
    <p role="alert" class="border-b border-border px-3 py-2 text-sm text-danger">
      {thread.error}
    </p>
  {/if}

  {#if thread.loading && !thread.loaded}
    <div role="status" aria-busy="true" aria-label="Loading messages" class="flex-1 space-y-3 p-3">
      <div class="h-12 w-2/3 animate-pulse rounded-md bg-surface-raised"></div>
      <div class="h-12 w-1/2 animate-pulse rounded-md bg-surface-raised"></div>
      <div class="h-12 w-3/5 animate-pulse rounded-md bg-surface-raised"></div>
    </div>
  {:else}
    <MessageList
      items={thread.items}
      pending={thread.pending}
      members={channel.members}
      {viewerId}
      {viewerIsAdmin}
      channelKind={channel.kind}
      channelId={channel.id}
      viewerLastReadId={dividerReadId}
      showReadDivider={dividerUnread > 0}
      {receiptsEnabled}
      unreadCount={dividerUnread}
      announce={chatSettings.announceMessages}
      hasMoreBefore={thread.hasMoreBefore}
      loadingOlder={thread.loadingOlder}
      aroundId={thread.aroundId}
      onloadolder={() => messages.loadOlder(channel.id)}
      onjumplatest={() => messages.loadLatest(channel.id)}
      onretry={(clientMsgId) => messages.retry(channel.id, clientMsgId)}
      ondiscard={(clientMsgId) => messages.discard(channel.id, clientMsgId)}
      onreact={(messageId, emoji) =>
        messages.toggleReaction(channel.id, messageId, emoji, viewerId)}
      onedit={(messageId, body) => messages.edit(channel.id, messageId, body)}
      ondelete={(messageId) => messages.remove(channel.id, messageId)}
      onpollvote={(messageId, pollId, optionIds) =>
        messages.votePoll(channel.id, messageId, pollId, optionIds)}
      onpollclear={(messageId, pollId) => messages.clearPollVotes(channel.id, messageId, pollId)}
      onpollclose={(messageId, pollId) => messages.closePoll(channel.id, messageId, pollId)}
      onread={(messageId) => read.markRead(channel.id, messageId, viewerId)}
    />
  {/if}

  <div class="px-4">
    <TypingIndicator channelId={channel.id} members={channel.members} {viewerId} />
  </div>

  <div class="px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:px-4 lg:pb-4">
    <Composer
      bind:this={composer}
      channelId={channel.id}
      channelKind={channel.kind}
      memberCount={channel.members.length}
      onsend={send}
      {disabledReason}
      placeholder={`Message ${channel.kind === 'side' ? '' : '#'}${name}`}
    />
  </div>

  {#if draggingFiles}
    <div
      class="pointer-events-none absolute inset-0 z-30 grid place-items-center border-2 border-dashed border-accent bg-bg/80"
      aria-hidden="true"
    >
      <div class="flex flex-col items-center gap-2 text-accent-fg">
        <Upload size={28} aria-hidden="true" />
        <p class="text-sm font-medium">Drop files to attach</p>
      </div>
    </div>
  {/if}
</section>

{#snippet mobileActions()}
  <IconButton label="Channel members" onclick={() => (membersOpen = true)}>
    <Users size={20} aria-hidden="true" />
  </IconButton>
  {#if canManage}
    <DropdownMenu
      label="Side chat actions"
      triggerLabel={`Actions for ${name}`}
      items={menuItems()}
      triggerClass="size-8 border-0 bg-transparent p-0 hover:bg-surface-hover"
    >
      {#snippet trigger()}
        <Ellipsis size={18} aria-hidden="true" />
      {/snippet}
    </DropdownMenu>
  {/if}
{/snippet}

<Dialog bind:open={searchOpen} title="Search this channel">
  <Input label="Search messages" bind:value={searchQuery} placeholder="Type at least two letters" />
  {#if searchQuery.trim().length >= 2}
    {#if searchResults.length === 0}
      <p class="mt-3 text-sm text-text-muted">No matching messages.</p>
    {:else}
      <ul class="mt-3 max-h-80 list-none space-y-1 overflow-y-auto p-0">
        {#each searchResults as message (message.id)}
          <li class="rounded-md px-2 py-1.5 hover:bg-surface-hover">
            <p class="text-xs font-medium text-text">
              {channel.members.find((member) => member.userId === message.authorId)?.name ??
                'Unknown'}
            </p>
            <p class="line-clamp-2 text-sm text-text-muted">{message.body}</p>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</Dialog>

<Dialog
  bind:open={membersOpen}
  title="Channel members"
  description={`${channel.members.length} ${channel.members.length === 1 ? 'member' : 'members'} in this conversation.`}
>
  <ul class="max-h-80 list-none space-y-2 overflow-y-auto p-0">
    {#each channel.members as member (member.userId)}
      <li class="flex items-center gap-2">
        <span class="relative inline-flex">
          <Avatar name={member.name} src={member.avatarUrl} class="size-8" />
          <PresenceDot userId={member.userId} class="absolute -right-0.5 -bottom-0.5" />
        </span>
        <span class="text-sm text-text">{member.name}</span>
        {#if member.userId === viewerId}
          <span class="text-xs text-text-muted">(you)</span>
        {/if}
      </li>
    {/each}
  </ul>
</Dialog>

<Dialog
  bind:open={renameOpen}
  title="Rename side chat"
  description="The new name is visible to everyone in this side chat."
>
  <form
    class="space-y-3"
    onsubmit={(event) => {
      event.preventDefault();
      void rename();
    }}
  >
    <Input label="Name" bind:value={renameName} maxlength={100} />
    {#if mutationError}
      <p role="alert" class="text-sm text-danger">{mutationError}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (renameOpen = false)} disabled={mutating}>
        Cancel
      </Button>
      <Button type="submit" loading={mutating}>Save name</Button>
    </div>
  </form>
</Dialog>

<Dialog
  bind:open={deleteOpen}
  title="Delete side chat?"
  description="Messages in this side chat are removed from view for everyone. This cannot be undone."
>
  {#if mutationError}
    <p role="alert" class="text-sm text-danger">{mutationError}</p>
  {/if}
  <div class="mt-4 flex justify-end gap-2">
    <Button variant="secondary" onclick={() => (deleteOpen = false)} disabled={mutating}>
      Cancel
    </Button>
    <Button variant="danger" loading={mutating} onclick={() => void remove()}>
      Delete side chat
    </Button>
  </div>
</Dialog>
