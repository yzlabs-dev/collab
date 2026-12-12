<!--
  PresenceDot: presence marker that never relies on color alone. The dot grows
  a visible shape difference (filled, donut, hollow) and carries both a
  tooltip and visually hidden text ("Online", "Away", "Offline").
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import { presence, PresenceStore } from '$lib/stores/presence.svelte';
  import { presenceLabel } from './labels';

  export interface PresenceDotProps {
    userId: string;
    store?: PresenceStore;
    class?: string;
  }

  let { userId, store = presence, class: className = '' }: PresenceDotProps = $props();

  const state = $derived(store.get(userId));
  const label = $derived(presenceLabel(state));
</script>

<span
  class={cx(
    'inline-grid size-3 place-items-center rounded-full border border-border bg-surface',
    className,
  )}
  title={label}
  data-presence={state}
>
  {#if state === 'active'}
    <span aria-hidden="true" class="size-2 rounded-full bg-success"></span>
  {:else if state === 'idle'}
    <span aria-hidden="true" class="grid size-2 place-items-center rounded-full bg-warning">
      <span class="size-1 rounded-full bg-surface"></span>
    </span>
  {:else}
    <span aria-hidden="true" class="size-2 rounded-full border-2 border-text-muted"></span>
  {/if}
  <span class="sr-only">{label}</span>
</span>
