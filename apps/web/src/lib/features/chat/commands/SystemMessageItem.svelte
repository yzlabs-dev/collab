<!--
  SystemMessageItem: server-authored command results such as
  "Maria created task [chip]". The body still goes through MentionBody so the
  task token resolves through the normal permission-checked cache.
-->
<script lang="ts">
  import type { MessageDto } from '@collab/shared';
  import MentionBody from '../mentions/MentionBody.svelte';

  export interface SystemMessageItemProps {
    message: MessageDto;
    authorName: string;
    viewerId: string;
  }

  let { message, authorName, viewerId }: SystemMessageItemProps = $props();
</script>

<div
  class="flex flex-wrap items-baseline gap-1 rounded-md px-2 py-0.5 text-sm text-text-muted"
  data-testid="system-message"
>
  <span class="font-medium text-text">{authorName}</span>
  <MentionBody body={message.body} {viewerId} class="inline text-sm" />
</div>
