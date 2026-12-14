<!--
  Checkbox: 18px custom box with accent fill when checked.
  Keyboard: Space toggles; the native input keeps focus and the label.
  Usage: <Checkbox label="Done" bind:checked />
-->
<script lang="ts">
  import { Check } from 'lucide-svelte';
  import { cx } from '$lib/utils/classes';

  export interface CheckboxProps {
    checked?: boolean;
    label: string;
    disabled?: boolean;
    name?: string;
    value?: string;
    class?: string;
    onchange?: (checked: boolean) => void;
  }

  let {
    checked = $bindable(false),
    label,
    disabled = false,
    name,
    value,
    class: className = '',
    onchange,
  }: CheckboxProps = $props();
</script>

<label
  class={cx(
    'inline-flex items-center gap-2 text-sm text-text',
    disabled && 'cursor-not-allowed opacity-50',
    className,
  )}
>
  <input
    type="checkbox"
    class="peer sr-only"
    bind:checked
    {disabled}
    {name}
    {value}
    onchange={() => onchange?.(checked)}
  />
  <span
    aria-hidden="true"
    class="grid size-[18px] shrink-0 place-items-center rounded-[4px] border border-border bg-surface-raised text-accent-text peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus-ring"
  >
    {#if checked}
      <Check size={12} strokeWidth={3} />
    {/if}
  </span>
  {label}
</label>
