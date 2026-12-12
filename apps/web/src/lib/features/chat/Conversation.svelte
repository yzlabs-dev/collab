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
  import Input from '$lib/components/ui/Input.svelte';
  import { channels } from '$lib/stores/channels.svelte';
  import { messages, ThreadState } from '$lib/stores/messages.svelte';
  import { goto } from '$app/navigation';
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
  import { MoreHorizontal } from 'lucide-svelte';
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
  const receiptsEnabled = $derived(channel.kind === 'dm' || channel.members.length <= 10);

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
  class="flex h-full min-h-0 flex-col rounded-lg border border-border bg-surface"
  aria-label={name}
>
  <header class="flex flex-wrap items-start gap-3 border-b border-border p-3">
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="truncate text-lg font-semibold text-text">
          {channel.kind === 'dm' || channel.kind === 'side' ? '' : '#'}{name}
        </h1>
        {#if channel.archivedAt !== null}
          <span class="rounded-full border border-warning px-2 py-0.5 text-xs text-warning">
            Archived
          </span>
        {/if}
      </div>
      {#if channel.topic}
        <p class="mt-0.5 truncate text-sm text-text-muted">{channel.topic}</p>
      {/if}
    </div>
    <button
      type="button"
      class="min-h-9 rounded-md border border-border px-3 text-sm text-text-muted hover:bg-surface-raised hover:text-text"
      onclick={() => (membersOpen = true)}
    >
      {channel.members.length}
      {channel.members.length === 1 ? 'member' : 'members'}
    </button>
    {#if canManage}
      <DropdownMenu
        label="Side chat actions"
        triggerLabel={`Actions for ${name}`}
        items={menuItems()}
      >
        {#snippet trigger()}
          <MoreHorizontal size={16} aria-hidden="true" />
        {/snippet}
      </DropdownMenu>
    {/if}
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
      announce={chatSettings.announceMessages}
      hasMoreBefore={thread.hasMoreBefore}
      loadingOlder={thread.loadingOlder}
      aroundId={thread.aroundId}
      onloadolder={() => messages.loadOlder(channel.id)}
      onjumplatest={() => messages.loadLatest(channel.id)}
      onretry={(clientMsgId) => messages.retry(channel.id, clientMsgId)}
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

  <div class="px-3">
    <TypingIndicator channelId={channel.id} members={channel.members} {viewerId} />
  </div>

  <div class="p-3">
    <Composer
      channelId={channel.id}
      channelKind={channel.kind}
      memberCount={channel.members.length}
      onsend={send}
      {disabledReason}
      placeholder={`Message ${channel.kind === 'side' ? '' : '#'}${name}`}
    />
  </div>
</section>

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
