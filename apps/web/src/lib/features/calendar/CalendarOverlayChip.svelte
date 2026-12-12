<!--
  CalendarOverlayChip: read-only milestone or task due date. Outlined with an
  icon and a text label, never colour alone. Not interactive.
-->
<script lang="ts">
  import type { OverlayItemDto } from '@collab/shared';
  import { cx } from '$lib/utils/classes';
  import { overlayKindLabel } from './labels';
  import { formatDateKey } from './time';
  import { Flag, ListTodo } from 'lucide-svelte';

  export interface OverlayChipProps {
    overlay: OverlayItemDto;
    compact?: boolean;
    class?: string;
  }

  let { overlay, compact = false, class: className = '' }: OverlayChipProps = $props();

  const kind = $derived(overlay.kind === 'milestone' ? 'Milestone' : 'Task');
  const tone = $derived(
    overlay.kind === 'milestone' ? 'border-warning text-warning' : 'border-info text-info',
  );
</script>

<span
  title={`${overlayKindLabel(overlay)}: ${overlay.title} (${formatDateKey(overlay.date, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })})`}
  class={cx(
    'flex w-full items-center gap-1 truncate rounded-sm border border-dashed bg-transparent px-1 py-0.5 text-[0.7rem] leading-tight',
    tone,
    className,
  )}
>
  {#if overlay.kind === 'milestone'}
    <Flag size={11} aria-hidden="true" class="shrink-0" />
  {:else}
    <ListTodo size={11} aria-hidden="true" class="shrink-0" />
  {/if}
  <span class="shrink-0 font-semibold">{compact ? kind : `${kind} due`}</span>
  <span class="min-w-0 truncate">{overlay.title}</span>
  <span class="sr-only">
    , due {formatDateKey(overlay.date, { month: 'short', day: 'numeric', year: 'numeric' })}
  </span>
</span>
