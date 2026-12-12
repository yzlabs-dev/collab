<!--
  Input: label, error text and aria-describedby wiring. Keyboard: native input.
  Usage: <Input label="Email" type="email" bind:value error={errors.email} />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import type { HTMLInputAttributes } from 'svelte/elements';

  export interface InputProps extends HTMLInputAttributes {
    label?: string;
    class?: string;
    error?: string;
  }

  let {
    label,
    error,
    id,
    value = $bindable(''),
    class: className = '',
    ...rest
  }: InputProps = $props();
  const generatedId = $props.id();
  const inputId = $derived(id ?? `input-${generatedId}`);
  const errorId = $derived(`${inputId}-error`);
</script>

<div class="flex flex-col gap-1">
  {#if label}
    <label for={inputId} class="text-sm font-medium text-text">{label}</label>
  {/if}
  <input
    {...rest}
    bind:value
    id={inputId}
    class={cx(
      'min-h-11 w-full rounded-md border bg-surface px-3 text-sm text-text placeholder:text-text-muted',
      error ? 'border-danger' : 'border-border',
      className,
    )}
    aria-invalid={error ? 'true' : undefined}
    aria-describedby={error ? errorId : undefined}
  />
  {#if error}
    <p id={errorId} class="text-sm text-danger">{error}</p>
  {/if}
</div>
