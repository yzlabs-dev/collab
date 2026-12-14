<!--
  SystemMessageItem: server-authored command results such as
  "Maria created task [chip]" on one line. The body still goes through
  MentionBody so the task token resolves through the normal
  permission-checked cache.
-->
<script lang="ts">
  import type { MessageDto } from '@collab/shared';
  import MentionBody from '../mentions/MentionBody.svelte';
  import { Info } from 'lucide-svelte';

  export interface SystemMessageItemProps {
    message: MessageDto;
    authorName: string;
  }

  let { message, authorName }: SystemMessageItemProps = $props();
</script>

<div
  class="mt-4 flex items-baseline gap-1.5 px-4 py-0.5 text-sm text-text-muted"
  data-testid="system-message"
>
  <Info size={14} aria-hidden="true" class="shrink-0 translate-y-0.5 text-text-subtle" />
  <span class="inline-flex flex-wrap items-baseline gap-1">
    <span class="font-medium text-text">{authorName}</span>
    <MentionBody body={message.body} class="markdown-chat inline text-sm" />
  </span>
</div>
