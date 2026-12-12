<!--
  MessageItem: one persisted message with reactions and keyboard-reachable
  actions (react, edit, delete). Bodies go through the shared sanitizing
  Markdown renderer; raw HTML never reaches the DOM unsanitized.
-->
<script lang="ts">
  import { parseMentionTokens, type ChannelKind, type MessageDto } from '@collab/shared';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import MentionBody from './mentions/MentionBody.svelte';
  import { cx } from '$lib/utils/classes';
  import { CURATED_EMOJI, emojiLabel, formatMessageTime } from './format';
  import AttachmentList from './attachments/AttachmentList.svelte';
  import PresenceDot from './presence/PresenceDot.svelte';
  import SystemMessageItem from './commands/SystemMessageItem.svelte';
  import PollCard from './polls/PollCard.svelte';

  export interface MessageItemProps {
    message: MessageDto;
    authorName: string;
    authorAvatar?: string | null;
    showHeader: boolean;
    viewerId: string;
    viewerIsAdmin?: boolean;
    channelKind: ChannelKind;
    highlight?: boolean;
    onreact: (emoji: string) => Promise<void> | void;
    onedit: (body: string) => Promise<void> | void;
    ondelete: () => Promise<void> | void;
    onpollvote?: (pollId: string, optionIds: string[]) => Promise<void> | void;
    onpollclear?: (pollId: string) => Promise<void> | void;
    onpollclose?: (pollId: string) => Promise<void> | void;
  }

  let {
    message,
    authorName,
    authorAvatar = null,
    showHeader,
    viewerId,
    viewerIsAdmin = false,
    channelKind,
    highlight = false,
    onreact,
    onedit,
    ondelete,
    onpollvote = () => {},
    onpollclear = () => {},
    onpollclose = () => {},
  }: MessageItemProps = $props();

  const canEdit = $derived(
    !message.deleted &&
      message.kind !== 'poll' &&
      message.authorId !== null &&
      message.authorId === viewerId,
  );
  const canDelete = $derived(
    !message.deleted && (message.authorId === viewerId || (viewerIsAdmin && channelKind !== 'dm')),
  );
  const mentionsViewer = $derived(
    !message.deleted &&
      parseMentionTokens(message.body).some(
        (token) => token.type === 'all' || (token.type === 'user' && token.id === viewerId),
      ),
  );

  let editing = $state(false);
  let editBody = $state('');
  let editError = $state('');
  let actionError = $state('');
  let reactionOpen = $state(false);
  let deleteOpen = $state(false);
  let emojiInput = $state('');
  let busy = $state(false);

  function startEdit(): void {
    editing = true;
    editBody = message.body;
    editError = '';
    actionError = '';
  }

  async function saveEdit(): Promise<void> {
    if (busy) return;
    const body = editBody.trim();
    if (!body) {
      editError = 'A message cannot be empty.';
      return;
    }
    busy = true;
    editError = '';
    try {
      await onedit(body);
      editing = false;
    } catch (cause) {
      editError = cause instanceof Error ? cause.message : 'Could not edit the message.';
    } finally {
      busy = false;
    }
  }

  async function remove(): Promise<void> {
    if (busy) return;
    busy = true;
    actionError = '';
    try {
      await ondelete();
      deleteOpen = false;
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : 'Could not delete the message.';
    } finally {
      busy = false;
    }
  }

  async function react(emoji: string): Promise<void> {
    const value = emoji.trim();
    if (!value) return;
    actionError = '';
    try {
      await onreact(value);
      emojiInput = '';
      reactionOpen = false;
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : 'Could not update the reaction.';
    }
  }

  function reactedByViewer(emoji: string): boolean {
    return (
      message.reactions.find((reaction) => reaction.emoji === emoji)?.userIds.includes(viewerId) ??
      false
    );
  }

  function editKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      editing = false;
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void saveEdit();
    }
  }
</script>

<article
  id={`message-${message.id}`}
  class={cx(
    'group rounded-md px-2 py-1',
    highlight && 'ring-2 ring-accent',
    mentionsViewer && 'border-l-2 border-accent bg-surface-raised',
    !showHeader && 'py-0.5',
  )}
  aria-label={`Message from ${authorName}${mentionsViewer ? ', mentions you' : ''}`}
>
  {#if mentionsViewer}
    <span class="sr-only">This message mentions you.</span>
  {/if}
  {#if message.deleted}
    <p class="text-sm italic text-text-muted">This message was deleted.</p>
  {:else if message.kind === 'system'}
    <SystemMessageItem {message} {authorName} {viewerId} />
  {:else}
    <div class="flex gap-2">
      <div class="w-8 shrink-0">
        {#if showHeader}
          <span class="relative inline-flex">
            <Avatar name={authorName} src={authorAvatar} class="size-8" />
            {#if message.authorId}
              <PresenceDot userId={message.authorId} class="absolute -right-0.5 -bottom-0.5" />
            {/if}
          </span>
        {/if}
      </div>
      <div class="min-w-0 flex-1">
        {#if showHeader}
          <div class="flex flex-wrap items-baseline gap-2">
            <span class="text-sm font-medium text-text">{authorName}</span>
            <time
              class="text-xs text-text-muted"
              datetime={new Date(message.createdAt).toISOString()}
            >
              {formatMessageTime(message.createdAt)}
            </time>
            {#if message.editedAt}
              <span class="text-xs text-text-muted">(edited)</span>
            {/if}
          </div>
        {/if}

        {#if editing}
          <div class="mt-1 space-y-2">
            <label for={`edit-${message.id}`} class="sr-only">Edit message</label>
            <textarea
              id={`edit-${message.id}`}
              class="min-h-16 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text"
              bind:value={editBody}
              onkeydown={editKeydown}></textarea>
            {#if editError}
              <p role="alert" class="text-sm text-danger">{editError}</p>
            {/if}
            <div class="flex gap-2">
              <button
                type="button"
                class="inline-flex min-h-9 items-center rounded-md bg-accent px-3 text-sm font-medium text-accent-text disabled:opacity-60"
                disabled={busy}
                onclick={() => void saveEdit()}
              >
                Save
              </button>
              <button
                type="button"
                class="inline-flex min-h-9 items-center rounded-md border border-border px-3 text-sm"
                onclick={() => (editing = false)}
              >
                Cancel
              </button>
            </div>
          </div>
        {:else if message.kind === 'poll' && message.poll}
          <PollCard
            poll={message.poll}
            {viewerId}
            {viewerIsAdmin}
            onvote={(optionIds) => onpollvote(message.poll!.id, optionIds)}
            onclear={() => onpollclear(message.poll!.id)}
            onclose={() => onpollclose(message.poll!.id)}
          />
        {:else}
          <MentionBody body={message.body} {viewerId} class="mt-0.5 text-sm" />
        {/if}

        {#if message.editedAt && !showHeader}
          <span class="text-xs text-text-muted">(edited)</span>
        {/if}

        <AttachmentList attachments={message.attachments} />

        {#if message.reactions.length > 0}
          <div class="mt-1 flex flex-wrap gap-1" aria-label="Reactions">
            {#each message.reactions as reaction (reaction.emoji)}
              <button
                type="button"
                class={cx(
                  'inline-flex min-h-8 items-center gap-1 rounded-full border px-2 text-xs',
                  reactedByViewer(reaction.emoji)
                    ? 'border-accent bg-surface-raised text-text'
                    : 'border-border bg-surface text-text-muted hover:bg-surface-raised',
                )}
                aria-pressed={reactedByViewer(reaction.emoji)}
                aria-label={`${emojiLabel(reaction.emoji)} reaction, ${reaction.userIds.length} ${reaction.userIds.length === 1 ? 'person' : 'people'}. Toggle`}
                onclick={() => void react(reaction.emoji)}
              >
                <span aria-hidden="true">{reaction.emoji}</span>
                <span>{reaction.userIds.length}</span>
              </button>
            {/each}
          </div>
        {/if}

        {#if actionError}
          <p role="alert" class="mt-1 text-sm text-danger">{actionError}</p>
        {/if}

        <div
          class="mt-1 flex flex-wrap gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
        >
          <button
            type="button"
            class="min-h-8 rounded-md px-2 text-xs text-text-muted hover:bg-surface-raised hover:text-text"
            aria-label="Add reaction"
            onclick={() => (reactionOpen = true)}
          >
            React
          </button>
          {#if canEdit}
            <button
              type="button"
              class="min-h-8 rounded-md px-2 text-xs text-text-muted hover:bg-surface-raised hover:text-text"
              aria-label="Edit message"
              onclick={startEdit}
            >
              Edit
            </button>
          {/if}
          {#if canDelete}
            <button
              type="button"
              class="min-h-8 rounded-md px-2 text-xs text-danger hover:bg-surface-raised"
              aria-label="Delete message"
              onclick={() => (deleteOpen = true)}
            >
              Delete
            </button>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</article>

<Dialog
  bind:open={reactionOpen}
  title="Add a reaction"
  description="Pick an emoji or type any emoji."
>
  <div class="grid grid-cols-8 gap-1" role="group" aria-label="Common reactions">
    {#each CURATED_EMOJI as item (item.emoji)}
      <button
        type="button"
        class="grid size-10 place-items-center rounded-md text-xl hover:bg-surface"
        aria-label={`React with ${item.label}`}
        onclick={() => void react(item.emoji)}
      >
        <span aria-hidden="true">{item.emoji}</span>
      </button>
    {/each}
  </div>
  <form
    class="mt-3 flex items-end gap-2"
    onsubmit={(event) => {
      event.preventDefault();
      void react(emojiInput);
    }}
  >
    <label for={`emoji-${message.id}`} class="sr-only">Any emoji</label>
    <input
      id={`emoji-${message.id}`}
      class="min-h-11 flex-1 rounded-md border border-border bg-surface px-3 text-sm text-text"
      placeholder="Type any emoji"
      bind:value={emojiInput}
    />
    <button
      type="submit"
      class="inline-flex min-h-11 items-center rounded-md bg-accent px-3 text-sm font-medium text-accent-text"
    >
      Add
    </button>
  </form>
</Dialog>

<Dialog
  bind:open={deleteOpen}
  title="Delete message?"
  description="This removes the message for everyone. It cannot be undone."
>
  <div class="flex justify-end gap-2">
    <button
      type="button"
      class="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm"
      onclick={() => (deleteOpen = false)}
    >
      Cancel
    </button>
    <button
      type="button"
      class="inline-flex min-h-11 items-center rounded-md bg-danger px-4 text-sm font-medium text-text-inverse disabled:opacity-60"
      disabled={busy}
      onclick={() => void remove()}
    >
      Delete message
    </button>
  </div>
</Dialog>
