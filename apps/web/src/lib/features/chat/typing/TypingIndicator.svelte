<!--
  TypingIndicator: one-line status above the composer with a reserved 20px
  height so the layout never jumps. Frames expire after 5 s and the viewer's
  own typing is filtered out by the store.
-->
<script lang="ts">
  import type { ChannelMemberSummary } from '@collab/shared';
  import { TypingStore, typing } from './store.svelte';

  export interface TypingIndicatorProps {
    channelId: string;
    members: ChannelMemberSummary[];
    viewerId: string;
    store?: TypingStore;
  }

  let { channelId, members, viewerId, store = typing }: TypingIndicatorProps = $props();

  const label = $derived(store.label(channelId, viewerId, members));
</script>

<p
  class="flex h-5 items-center gap-1 px-1 text-xs text-text-muted"
  role="status"
  aria-live="polite"
  aria-atomic="true"
  data-testid="typing-indicator"
>
  {#if label}
    <span class="flex gap-0.5" aria-hidden="true">
      <span class="size-1 rounded-full bg-text-muted motion-safe:animate-pulse"></span>
      <span
        class="size-1 rounded-full bg-text-muted motion-safe:animate-pulse [animation-delay:150ms]"
      ></span>
      <span
        class="size-1 rounded-full bg-text-muted motion-safe:animate-pulse [animation-delay:300ms]"
      ></span>
    </span>
  {/if}
  {label}
</p>
