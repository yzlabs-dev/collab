<!--
  Kbd: keyboard shortcut hint. Never used as the only label for a control.
  Keyboard: not interactive.
  Usage: <Kbd>/</Kbd>
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  export interface KbdProps {
    children?: Snippet;
    class?: string;
  }

  let { children, class: className = '' }: KbdProps = $props();
</script>

<kbd
  class="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-xs text-text-muted {className}"
>
  {@render children?.()}
</kbd>
