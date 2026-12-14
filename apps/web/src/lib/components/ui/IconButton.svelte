<!--
  IconButton: icon-only control, 32px on desktop and 40px on coarse pointers.
  Always requires an accessible label.
  Keyboard: Enter/Space activate, native focus.
  Usage: <IconButton label="Notifications"><Bell /></IconButton>
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  export interface IconButtonProps extends HTMLButtonAttributes {
    label: string;
    class?: string;
    children?: Snippet;
  }

  let { label, class: className = '', children, ...rest }: IconButtonProps = $props();
</script>

<button
  {...rest}
  type={rest.type ?? 'button'}
  aria-label={label}
  class={cx(
    'inline-grid size-8 shrink-0 place-items-center rounded-md text-text-muted transition-colors coarse:size-10',
    'hover:bg-surface-hover hover:text-text disabled:cursor-not-allowed disabled:opacity-50',
    className,
  )}
>
  {@render children?.()}
</button>
