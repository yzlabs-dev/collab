<!--
  ToolbarButton: icon button for the note editor toolbar. The accessible name is
  always the formatting label; `pressed` exposes the active state to assistive
  technology and the native title carries the shortcut hint.
  Keyboard: Enter/Space activate, native focus ring.
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import type { Snippet } from 'svelte';

  export interface ToolbarButtonProps extends HTMLButtonAttributes {
    label: string;
    pressed?: boolean;
    tooltip?: string;
    class?: string;
    children?: Snippet;
  }

  let {
    label,
    pressed,
    tooltip,
    disabled = false,
    class: className = '',
    children,
    ...rest
  }: ToolbarButtonProps = $props();
</script>

<button
  {...rest}
  type="button"
  aria-label={label}
  aria-pressed={pressed === undefined ? undefined : pressed}
  title={tooltip ?? label}
  class={cx(
    'inline-grid size-11 place-items-center rounded-md text-text-muted hover:bg-surface-raised hover:text-text disabled:cursor-not-allowed disabled:opacity-50 sm:size-9',
    pressed ? 'bg-surface-raised text-text' : '',
    className,
  )}
  {disabled}
>
  {@render children?.()}
</button>
