<!--
  Button: native button with variants. Keyboard: Enter/Space activate, native focus.
  Usage: <Button variant="secondary" onclick={save}>Save</Button>
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

  export interface ButtonProps extends HTMLButtonAttributes {
    variant?: Variant;
    class?: string;
    loading?: boolean;
    children?: Snippet;
  }

  let {
    variant = 'primary',
    loading = false,
    disabled = false,
    class: className = '',
    children,
    ...rest
  }: ButtonProps = $props();

  const variants: Record<Variant, string> = {
    primary: 'bg-accent text-accent-text hover:bg-accent-hover',
    secondary: 'border border-border bg-surface text-text hover:bg-surface-raised',
    ghost: 'text-text hover:bg-surface-raised',
    danger: 'bg-danger text-text-inverse hover:opacity-90',
  };
</script>

<button
  {...rest}
  type={rest.type ?? 'button'}
  class={cx(
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
    variants[variant],
    className,
  )}
  disabled={disabled || loading}
  aria-busy={loading || undefined}
>
  {#if loading}
    <span
      class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-hidden="true"
    ></span>
  {/if}
  {@render children?.()}
</button>
