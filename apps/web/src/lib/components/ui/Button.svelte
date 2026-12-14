<!--
  Button: native button (or link when `href` is set) with variants and sizes.
  Keyboard: Enter/Space activate, native focus. Loading keeps the width and sets
  aria-busy; one filled primary per view.
  Usage: <Button variant="secondary" size="sm" onclick={save}>Save</Button>
-->
<script lang="ts">
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import { cx } from '$lib/utils/classes';
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';
  type Size = 'sm' | 'md' | 'lg';

  export interface ButtonProps extends HTMLButtonAttributes {
    variant?: Variant;
    size?: Size;
    href?: string;
    target?: string;
    rel?: string;
    class?: string;
    loading?: boolean;
    children?: Snippet;
  }

  let {
    variant = 'primary',
    size = 'md',
    href,
    target,
    rel,
    loading = false,
    disabled = false,
    class: className = '',
    children,
    ...rest
  }: ButtonProps = $props();

  const variants: Record<Variant, string> = {
    primary: 'bg-accent text-accent-text hover:bg-accent-hover',
    secondary: 'border border-border text-text hover:bg-surface-hover',
    ghost: 'text-text-muted hover:bg-surface-hover hover:text-text',
    danger: 'bg-danger-solid text-text-inverse hover:opacity-90',
    icon: 'text-text-muted hover:bg-surface-hover hover:text-text',
  };

  const sizes: Record<Size, string> = {
    sm: 'h-8 px-2.5 coarse:h-11',
    md: 'h-9 px-3.5 coarse:h-11',
    lg: 'h-10 px-4 coarse:h-11',
  };

  const classes = $derived(
    cx(
      'inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors',
      'disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
      variant === 'icon' ? 'size-8 px-0 coarse:size-10' : sizes[size],
      variants[variant],
      className,
    ),
  );
</script>

{#if href}
  <a {href} {target} {rel} class={classes}>
    {#if loading}
      <Spinner />
    {/if}
    {@render children?.()}
  </a>
{:else}
  <button
    {...rest}
    type={rest.type ?? 'button'}
    class={classes}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
  >
    {#if loading}
      <Spinner />
    {/if}
    {@render children?.()}
  </button>
{/if}
