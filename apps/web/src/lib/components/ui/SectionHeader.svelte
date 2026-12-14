<!--
  SectionHeader: quiet uppercase section label with an optional trailing action.
  Keyboard: the action keeps its own semantics; use IconButton with a label.
  Usage: <SectionHeader title="Channels">{#snippet action()}<IconButton .../>{/snippet}</SectionHeader>
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import type { Snippet } from 'svelte';

  export interface SectionHeaderProps {
    title: string;
    action?: Snippet;
    class?: string;
  }

  let { title, action, class: className = '' }: SectionHeaderProps = $props();
</script>

<div class={cx('flex min-h-8 items-center justify-between gap-2 px-1', className)}>
  <h2 class="text-xs font-medium uppercase tracking-wide text-text-muted">{title}</h2>
  {#if action}
    <div class="flex shrink-0 items-center gap-1">{@render action()}</div>
  {/if}
</div>
