<!--
  Conversation: channel header, message list and composer. Data comes from the
  messages store (REST history plus live WS frames).
-->
<script lang="ts">
  import type { ChannelDto } from '@collab/shared';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import { messages, ThreadState } from '$lib/stores/messages.svelte';
  import { channelDisplayName } from './format';
  import { chatDrafts } from './drafts.svelte';
  import Composer from './Composer.svelte';
  import MessageList from './MessageList.svelte';
  import { chatSettings } from './settings.svelte';
  import { SvelteSet } from 'svelte/reactivity';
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
  let loadedKey = '';
  const failedSeen = new SvelteSet<string>();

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
</script>

<section
  class="flex h-full min-h-0 flex-col rounded-lg border border-border bg-surface"
  aria-label={name}
>
  <header class="flex flex-wrap items-start gap-3 border-b border-border p-3">
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="truncate text-lg font-semibold text-text">
          {channel.kind === 'dm' ? '' : '#'}{name}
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
  </header>

  {#if thread.error}
    <p role="alert" class="border-b border-border px-3 py-2 text-sm text-danger">
      {thread.error}
    </p>
  {/if}

  {#if thread.loading && !thread.loaded}
    <div aria-busy="true" aria-label="Loading messages" class="flex-1 space-y-3 p-3">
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
    />
  {/if}

  <div class="p-3">
    <Composer
      channelId={channel.id}
      channelKind={channel.kind}
      onsend={send}
      {disabledReason}
      placeholder={`Message #${name}`}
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
        <Avatar name={member.name} src={member.avatarUrl} class="size-8" />
        <span class="text-sm text-text">{member.name}</span>
        {#if member.userId === viewerId}
          <span class="text-xs text-text-muted">(you)</span>
        {/if}
      </li>
    {/each}
  </ul>
</Dialog>
