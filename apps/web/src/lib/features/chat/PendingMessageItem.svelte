<!--
  PendingMessageItem: optimistic message while the ack is in flight, with
  Retry (same `clientMsgId`, the server de-duplicates) and Delete on failure.
-->
<script lang="ts">
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import type { PendingMessage } from '$lib/stores/messages.svelte';
  import MentionBody from './mentions/MentionBody.svelte';
  import { formatMessageTime } from './format';
  import AttachmentList from './attachments/AttachmentList.svelte';
  import { Clock } from 'lucide-svelte';

  export interface PendingMessageItemProps {
    pending: PendingMessage;
    authorName: string;
    authorAvatar?: string | null;
    showHeader: boolean;
    onretry: () => void;
    ondelete?: () => void;
  }

  let {
    pending,
    authorName,
    authorAvatar = null,
    showHeader,
    onretry,
    ondelete = () => {},
  }: PendingMessageItemProps = $props();
</script>

<article
  class="group relative flex gap-3 px-4 opacity-60 {showHeader ? 'mt-4 py-1' : 'py-0.5'}"
  aria-label={`Message from ${authorName}, ${pending.status === 'failed' ? 'failed to send' : 'sending'}`}
>
  <div class="w-9 shrink-0" aria-hidden="true">
    {#if showHeader}
      <span class="mt-0.5 inline-flex">
        <Avatar name={authorName} src={authorAvatar} class="size-9" />
      </span>
    {/if}
  </div>
  <div class="min-w-0 flex-1 pb-0.5">
    {#if showHeader}
      <div class="flex flex-wrap items-baseline gap-2">
        <span class="text-sm font-semibold text-text">{authorName}</span>
        <time
          class="text-xs tabular-nums text-text-subtle"
          datetime={new Date(pending.createdAt).toISOString()}
        >
          {formatMessageTime(pending.createdAt)}
        </time>
        <Clock size={12} aria-hidden="true" class="text-text-muted" />
      </div>
    {/if}
    <MentionBody body={pending.body} class="markdown-chat text-[0.9375rem] leading-[22px]" />
    <AttachmentList attachments={pending.attachments} />
    {#if pending.status === 'failed'}
      <p role="alert" class="mt-1 text-sm text-danger">Failed to send. {pending.error}</p>
      <div class="mt-1 flex gap-1">
        <Button size="sm" variant="ghost" onclick={onretry}>Retry</Button>
        <Button size="sm" variant="ghost" class="text-danger" onclick={ondelete}>Delete</Button>
      </div>
    {:else}
      <p role="status" class="mt-0.5 text-xs text-text-muted">Sending…</p>
    {/if}
  </div>
</article>
