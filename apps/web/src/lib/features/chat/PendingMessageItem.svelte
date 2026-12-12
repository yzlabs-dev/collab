<!--
  PendingMessageItem: optimistic message while the ack is in flight, with a
  retry that reuses the same clientMsgId (server de-duplicates).
-->
<script lang="ts">
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import type { PendingMessage } from '$lib/stores/messages.svelte';
  import MentionBody from './mentions/MentionBody.svelte';
  import { formatMessageTime } from './format';
  import AttachmentList from './attachments/AttachmentList.svelte';

  export interface PendingMessageItemProps {
    pending: PendingMessage;
    authorName: string;
    authorAvatar?: string | null;
    showHeader: boolean;
    viewerId?: string;
    onretry: () => void;
  }

  let {
    pending,
    authorName,
    authorAvatar = null,
    showHeader,
    viewerId = '',
    onretry,
  }: PendingMessageItemProps = $props();
</script>

<article
  class="rounded-md px-2 py-1 opacity-90"
  aria-label={`Message from ${authorName}, ${pending.status === 'failed' ? 'failed to send' : 'sending'}`}
>
  <div class="flex gap-2">
    <div class="w-8 shrink-0">
      {#if showHeader}
        <Avatar name={authorName} src={authorAvatar} class="size-8" />
      {/if}
    </div>
    <div class="min-w-0 flex-1">
      {#if showHeader}
        <div class="flex flex-wrap items-baseline gap-2">
          <span class="text-sm font-medium text-text">{authorName}</span>
          <time
            class="text-xs text-text-muted"
            datetime={new Date(pending.createdAt).toISOString()}
          >
            {formatMessageTime(pending.createdAt)}
          </time>
        </div>
      {/if}
      <MentionBody body={pending.body} {viewerId} class="mt-0.5 text-sm" />
      <AttachmentList attachments={pending.attachments} />
      {#if pending.status === 'failed'}
        <p role="alert" class="mt-1 text-sm text-danger">
          Failed to send. {pending.error}
        </p>
        <button
          type="button"
          class="mt-1 min-h-9 rounded-md border border-border px-3 text-sm text-text hover:bg-surface-raised"
          onclick={onretry}
        >
          Retry
        </button>
      {:else}
        <p role="status" class="mt-1 text-xs text-text-muted">Sending…</p>
      {/if}
    </div>
  </div>
</article>
