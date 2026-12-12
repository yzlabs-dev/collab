<!--
  TypingIndicator: one-line status above the composer. Frames expire after 5 s
  and the viewer's own typing is filtered out by the store.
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
  class="min-h-5 px-1 text-xs text-text-muted"
  role="status"
  aria-live="polite"
  aria-atomic="true"
  data-testid="typing-indicator"
>
  {label}
</p>
