<!--
  Select: styled native select with the shared field recipe.
  Keyboard: native select keys; the chevron is decorative.
  Usage: <Select label="Priority" options={[...]} bind:value />
-->
<script lang="ts">
  import { ChevronDown } from 'lucide-svelte';
  import { cx } from '$lib/utils/classes';
  import type { HTMLSelectAttributes } from 'svelte/elements';

  export interface SelectOption {
    value: string;
    label: string;
    disabled?: boolean;
  }

  export interface SelectProps extends Omit<HTMLSelectAttributes, 'value'> {
    label?: string;
    class?: string;
    error?: string;
    options: SelectOption[];
    value?: string;
  }

  let {
    label,
    error,
    id,
    value = $bindable(''),
    options,
    class: className = '',
    ...rest
  }: SelectProps = $props();
  const generatedId = $props.id();
  const selectId = $derived(id ?? `select-${generatedId}`);
  const errorId = $derived(`${selectId}-error`);
</script>

<div class="flex flex-col gap-1">
  {#if label}
    <label for={selectId} class="text-sm font-medium text-text">{label}</label>
  {/if}
  <div class="relative">
    <select
      {...rest}
      bind:value
      id={selectId}
      class={cx(
        'h-9 w-full appearance-none rounded-md border bg-surface-raised px-3 pr-9 text-sm text-text coarse:h-11',
        error ? 'border-danger' : 'border-border focus-visible:border-border-strong',
        className,
      )}
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      {#each options as option (option.value)}
        <option value={option.value} disabled={option.disabled}>{option.label}</option>
      {/each}
    </select>
    <ChevronDown
      size={16}
      aria-hidden="true"
      class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-muted"
    />
  </div>
  {#if error}
    <p id={errorId} class="text-xs text-danger">{error}</p>
  {/if}
</div>
