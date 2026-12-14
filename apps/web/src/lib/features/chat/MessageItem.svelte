<!--
  MessageItem: one persisted message. Rows are compact and grouped; actions
  live in a floating toolbar that reserves no space, a long-press sheet on
  touch, and keyboard access on the row (Enter / Shift+F10). Bodies go through
  the shared sanitizing Markdown renderer; raw HTML never reaches the DOM
  unsanitized.
-->
<script lang="ts">
  import { parseMentionTokens, type ChannelKind, type MessageDto } from '@collab/shared';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import MentionBody from './mentions/MentionBody.svelte';
  import { cx } from '$lib/utils/classes';
  import { CURATED_EMOJI, emojiLabel, formatMessageTime } from './format';
  import AttachmentList from './attachments/AttachmentList.svelte';
  import PresenceDot from './presence/PresenceDot.svelte';
  import SystemMessageItem from './commands/SystemMessageItem.svelte';
  import PollCard from './polls/PollCard.svelte';
  import { DropdownMenu as Menu, Popover as PopoverPrimitive } from 'bits-ui';
  import { Ellipsis, Pencil, SmilePlus, Trash2 } from 'lucide-svelte';

  export interface MessageItemProps {
    message: MessageDto;
    authorName: string;
    authorAvatar?: string | null;
    showHeader: boolean;
    viewerId: string;
    viewerIsAdmin?: boolean;
    channelKind: ChannelKind;
    channelId?: string;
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
    channelId = '',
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
  let toolbarReactionOpen = $state(false);
  let deleteOpen = $state(false);
  let actionsOpen = $state(false);
  let copied = $state(false);
  let emojiInput = $state('');
  let busy = $state(false);

  const QUICK_REACTIONS = CURATED_EMOJI.slice(0, 8);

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
      toolbarReactionOpen = false;
      actionsOpen = false;
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : 'Could not update the reaction.';
    }
  }

  async function copyLink(): Promise<void> {
    const base = channelId ? `${location.origin}/chat/${channelId}` : location.href.split('#')[0];
    const url = `${base}#message-${message.id}`;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      actionError = 'Could not copy the link.';
    }
    actionsOpen = false;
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
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void saveEdit();
    }
  }

  function rowKeydown(event: KeyboardEvent): void {
    if (editing) return;
    if (event.key === 'F10' && event.shiftKey) {
      event.preventDefault();
      actionsOpen = true;
    } else if (event.key === 'Enter' && event.target === event.currentTarget) {
      event.preventDefault();
      actionsOpen = true;
    }
  }

  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  let pressOrigin = { x: 0, y: 0 };

  function cancelPress(): void {
    if (pressTimer !== null) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
  }

  function pointerDown(event: PointerEvent): void {
    if (event.pointerType !== 'touch') return;
    if ((event.target as HTMLElement).closest('button, a, input, textarea, summary, label')) return;
    pressOrigin = { x: event.clientX, y: event.clientY };
    cancelPress();
    pressTimer = setTimeout(() => {
      pressTimer = null;
      actionsOpen = true;
    }, 500);
  }

  function pointerMove(event: PointerEvent): void {
    if (pressTimer === null) return;
    if (
      Math.abs(event.clientX - pressOrigin.x) > 10 ||
      Math.abs(event.clientY - pressOrigin.y) > 10
    ) {
      cancelPress();
    }
  }

  function contextMenu(event: MouseEvent): void {
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      event.preventDefault();
      cancelPress();
      actionsOpen = true;
    }
  }
</script>

{#snippet reactionPicker()}
  <div class="grid grid-cols-8 gap-1" role="group" aria-label="Common reactions">
    {#each CURATED_EMOJI as item (item.emoji)}
      <button
        type="button"
        class="grid size-7 place-items-center rounded-md text-base hover:bg-surface-hover"
        aria-label={`React with ${item.label}`}
        onclick={() => void react(item.emoji)}
      >
        <span aria-hidden="true">{item.emoji}</span>
      </button>
    {/each}
  </div>
  <form
    class="mt-2 flex items-center gap-2"
    onsubmit={(event) => {
      event.preventDefault();
      void react(emojiInput);
    }}
  >
    <input
      class="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-sm text-text"
      placeholder="Type any emoji"
      aria-label="Any emoji"
      bind:value={emojiInput}
    />
    <Button type="submit" size="sm">Add</Button>
  </form>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<article
  id={`message-${message.id}`}
  tabindex="0"
  class={cx(
    'group relative flex gap-3 rounded-sm px-4 outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-inset',
    showHeader ? 'mt-4 py-1' : 'py-0.5',
    'lg:hover:bg-surface-hover/60',
    mentionsViewer && 'border-l-2 border-accent bg-accent-soft',
    highlight && 'ring-2 ring-accent',
  )}
  aria-label={`Message from ${authorName}${mentionsViewer ? ', mentions you' : ''}`}
  onkeydown={rowKeydown}
  onpointerdown={pointerDown}
  onpointermove={pointerMove}
  onpointerup={cancelPress}
  onpointercancel={cancelPress}
  onpointerleave={cancelPress}
  oncontextmenu={contextMenu}
>
  {#if mentionsViewer}
    <span class="sr-only">This message mentions you.</span>
  {/if}
  {#if message.deleted}
    <p class="px-4 py-1 text-sm italic text-text-muted">This message was deleted.</p>
  {:else if message.kind === 'system'}
    <SystemMessageItem {message} {authorName} />
  {:else}
    <div class="w-9 shrink-0 text-right" aria-hidden="true">
      {#if showHeader}
        <span class="relative mt-0.5 inline-flex">
          <Avatar name={authorName} src={authorAvatar} class="size-9" />
          {#if message.authorId}
            <PresenceDot userId={message.authorId} class="absolute -right-0.5 -bottom-0.5" />
          {/if}
        </span>
      {:else}
        <time
          class="hidden pt-[3px] text-[10px] leading-[22px] tabular-nums text-text-subtle group-hover:block group-focus-within:block"
          datetime={new Date(message.createdAt).toISOString()}
          aria-hidden="true"
        >
          {formatMessageTime(message.createdAt)}
        </time>
      {/if}
    </div>

    <div class="min-w-0 flex-1 pb-0.5">
      {#if showHeader}
        <div class="flex flex-wrap items-baseline gap-2">
          <span class="text-sm font-semibold text-text">{authorName}</span>
          <time
            class="text-xs tabular-nums text-text-subtle"
            datetime={new Date(message.createdAt).toISOString()}
          >
            {formatMessageTime(message.createdAt)}
          </time>
        </div>
      {/if}

      {#if editing}
        <div class="mt-1 space-y-2">
          <label for={`edit-${message.id}`} class="sr-only">Edit message</label>
          <textarea
            id={`edit-${message.id}`}
            class="min-h-16 w-full rounded-xl border border-line bg-surface-raised px-3 py-2 text-sm text-text focus-visible:ring-2 focus-visible:ring-focus-ring"
            bind:value={editBody}
            onkeydown={editKeydown}></textarea>
          {#if editError}
            <p role="alert" class="text-sm text-danger">{editError}</p>
          {/if}
          <div class="flex gap-2">
            <Button size="sm" disabled={busy} onclick={() => void saveEdit()}>Save</Button>
            <Button size="sm" variant="ghost" onclick={() => (editing = false)}>Cancel</Button>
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
        <div class="flex flex-wrap items-baseline">
          <MentionBody
            body={message.body}
            class="markdown-chat min-w-0 text-[0.9375rem] leading-[22px]"
          />
          {#if message.editedAt}
            <span class="ml-1 shrink-0 text-xs text-text-subtle">(edited)</span>
          {/if}
        </div>
      {/if}

      <AttachmentList attachments={message.attachments} />

      {#if message.kind !== 'poll' && message.reactions.length > 0}
        <div class="mt-1 flex flex-wrap items-center gap-1" aria-label="Reactions">
          {#each message.reactions as reaction (reaction.emoji)}
            <button
              type="button"
              class={cx(
                'flex h-6 items-center gap-1 rounded-full px-2 text-xs transition-colors',
                reactedByViewer(reaction.emoji)
                  ? 'bg-accent-soft text-accent-fg ring-1 ring-accent/40'
                  : 'bg-surface-active text-text-muted hover:bg-surface-hover',
              )}
              aria-pressed={reactedByViewer(reaction.emoji)}
              aria-label={`${emojiLabel(reaction.emoji)} reaction, ${reaction.userIds.length} ${reaction.userIds.length === 1 ? 'person' : 'people'}. Toggle`}
              onclick={() => void react(reaction.emoji)}
            >
              <span aria-hidden="true">{reaction.emoji}</span>
              <span class="tabular-nums">{reaction.userIds.length}</span>
            </button>
          {/each}
          <PopoverPrimitive.Root bind:open={reactionOpen}>
            <PopoverPrimitive.Trigger
              class="flex h-6 w-7 items-center justify-center rounded-full bg-surface-active text-xs text-text-muted hover:bg-surface-hover hover:text-text"
              aria-label="Add reaction"
            >
              <span aria-hidden="true">＋</span>
            </PopoverPrimitive.Trigger>
            <PopoverPrimitive.Portal>
              <PopoverPrimitive.Content
                sideOffset={6}
                class="z-50 w-64 rounded-lg border border-line bg-surface-raised p-2 shadow-md"
                role="dialog"
                aria-label="Add a reaction"
              >
                {@render reactionPicker()}
              </PopoverPrimitive.Content>
            </PopoverPrimitive.Portal>
          </PopoverPrimitive.Root>
        </div>
      {/if}

      {#if actionError}
        <p role="alert" class="mt-1 text-sm text-danger">{actionError}</p>
      {/if}
      {#if copied}
        <p role="status" class="sr-only">Link copied.</p>
      {/if}
    </div>

    <div
      class={cx(
        'absolute -top-3 right-4 z-10 items-center gap-0.5 rounded-md border border-line bg-surface-raised p-0.5 shadow-sm',
        toolbarReactionOpen ? 'flex' : 'hidden group-focus-within:flex group-hover:flex',
      )}
      role="toolbar"
      aria-label={`Actions for message from ${authorName}`}
    >
      <PopoverPrimitive.Root bind:open={toolbarReactionOpen}>
        <PopoverPrimitive.Trigger
          class="inline-grid size-7 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text"
          aria-label="Add reaction"
        >
          <SmilePlus size={15} aria-hidden="true" />
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            sideOffset={6}
            class="z-50 w-64 rounded-lg border border-line bg-surface-raised p-2 shadow-md"
            role="dialog"
            aria-label="Add a reaction"
          >
            {@render reactionPicker()}
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
      {#if canEdit}
        <IconButton label="Edit message" class="size-7" onclick={startEdit}>
          <Pencil size={15} aria-hidden="true" />
        </IconButton>
      {/if}
      <Menu.Root>
        <Menu.Trigger
          class="inline-grid size-7 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text"
          aria-label="More message actions"
        >
          <Ellipsis size={15} aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            class="z-50 min-w-40 rounded-lg border border-line bg-surface-raised p-1 shadow-md"
          >
            <Menu.Item
              class="flex h-8 cursor-pointer items-center rounded-md px-2.5 text-sm text-text data-[highlighted]:bg-surface-hover"
              onSelect={() => void copyLink()}
            >
              Copy link
            </Menu.Item>
            {#if canEdit}
              <Menu.Item
                class="flex h-8 cursor-pointer items-center rounded-md px-2.5 text-sm text-text data-[highlighted]:bg-surface-hover"
                onSelect={startEdit}
              >
                Edit
              </Menu.Item>
            {/if}
            {#if canDelete}
              <Menu.Item
                class="flex h-8 cursor-pointer items-center rounded-md px-2.5 text-sm text-danger data-[highlighted]:bg-surface-hover"
                onSelect={() => (deleteOpen = true)}
              >
                Delete
              </Menu.Item>
            {/if}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
    </div>
  {/if}
</article>

<Dialog bind:open={actionsOpen} title="Message actions" description={`From ${authorName}`}>
  <div class="flex flex-wrap gap-1" role="group" aria-label="Quick reactions">
    {#each QUICK_REACTIONS as item (item.emoji)}
      <button
        type="button"
        class="grid size-9 place-items-center rounded-md text-xl hover:bg-surface-hover"
        aria-label={`React with ${item.label}`}
        onclick={() => void react(item.emoji)}
      >
        <span aria-hidden="true">{item.emoji}</span>
      </button>
    {/each}
  </div>
  <div class="mt-3 flex flex-col gap-1">
    <Button variant="ghost" class="justify-start" onclick={() => void copyLink()}>Copy link</Button>
    {#if canEdit}
      <Button
        variant="ghost"
        class="justify-start"
        onclick={() => {
          actionsOpen = false;
          startEdit();
        }}
      >
        Edit
      </Button>
    {/if}
    {#if canDelete}
      <Button
        variant="ghost"
        class="justify-start text-danger"
        onclick={() => {
          actionsOpen = false;
          deleteOpen = true;
        }}
      >
        <Trash2 size={16} aria-hidden="true" /> Delete
      </Button>
    {/if}
  </div>
</Dialog>

<Dialog
  bind:open={deleteOpen}
  title="Delete message?"
  description="This removes the message for everyone. It cannot be undone."
>
  <div class="flex justify-end gap-2">
    <Button variant="secondary" onclick={() => (deleteOpen = false)}>Cancel</Button>
    <Button variant="danger" disabled={busy} onclick={() => void remove()}>Delete message</Button>
  </div>
</Dialog>
