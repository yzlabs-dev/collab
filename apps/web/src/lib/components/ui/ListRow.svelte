<!--
  ListRow: dense clickable row with hover, selected indicator and optional link.
  Keyboard: native button/link activation; selection is announced with aria-current.
  Usage: <ListRow href="/chat/1" current={selected}>Channel</ListRow>
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import type { Snippet } from 'svelte';

  export interface ListRowProps {
    href?: string;
    current?: boolean;
    class?: string;
    ariaLabel?: string;
    onclick?: (event: MouseEvent) => void;
    children?: Snippet;
  }

  let {
    href,
    current = false,
    class: className = '',
    ariaLabel,
    onclick,
    children,
  }: ListRowProps = $props();

  const classes = $derived(
    cx(
      'relative flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-text transition-colors',
      'before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full',
      'hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring',
      current ? 'bg-surface-active before:bg-accent' : 'before:bg-transparent',
      className,
    ),
  );
</script>

{#if href}
  <a
    {href}
    aria-current={current ? 'page' : undefined}
    aria-label={ariaLabel}
    class={classes}
    {onclick}
  >
    {@render children?.()}
  </a>
{:else}
  <button
    type="button"
    aria-current={current ? 'true' : undefined}
    aria-label={ariaLabel}
    class={classes}
    {onclick}
  >
    {@render children?.()}
  </button>
{/if}
