<!--
  IconButton: 44x44 icon-only button. Always requires an accessible label.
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
    'inline-grid size-11 place-items-center rounded-md text-text-muted transition-colors hover:bg-surface-raised hover:text-text disabled:cursor-not-allowed disabled:opacity-60',
    className,
  )}
>
  {@render children?.()}
</button>
