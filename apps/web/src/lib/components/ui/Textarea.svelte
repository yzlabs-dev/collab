<!--
  Textarea: label and error wiring, native text editing keys.
  Usage: <Textarea label="Notes" rows={4} bind:value />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import type { HTMLTextareaAttributes } from 'svelte/elements';

  export interface TextareaProps extends HTMLTextareaAttributes {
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
  }: TextareaProps = $props();
  const generatedId = $props.id();
  const textareaId = $derived(id ?? `textarea-${generatedId}`);
  const errorId = $derived(`${textareaId}-error`);
</script>

<div class="flex flex-col gap-1">
  {#if label}
    <label for={textareaId} class="text-sm font-medium text-text">{label}</label>
  {/if}
  <textarea
    {...rest}
    bind:value
    id={textareaId}
    class={cx(
      'min-h-24 w-full rounded-md border bg-surface-raised px-3 py-2 text-sm text-text placeholder:text-text-subtle',
      error ? 'border-danger' : 'border-border focus-visible:border-border-strong',
      className,
    )}
    aria-invalid={error ? 'true' : undefined}
    aria-describedby={error ? errorId : undefined}></textarea>
  {#if error}
    <p id={errorId} class="text-xs text-danger">{error}</p>
  {/if}
</div>
