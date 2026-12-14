<!--
  Switch: boolean toggle announced as a switch.
  Keyboard: Space or Enter toggles.
  Usage: <Switch label="Announce new messages" bind:checked />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';

  export interface SwitchProps {
    checked?: boolean;
    label: string;
    disabled?: boolean;
    class?: string;
    onchange?: (checked: boolean) => void;
  }

  let {
    checked = $bindable(false),
    label,
    disabled = false,
    class: className = '',
    onchange,
  }: SwitchProps = $props();
</script>

<button
  type="button"
  role="switch"
  aria-checked={checked}
  {disabled}
  class={cx(
    'inline-flex items-center gap-2 text-sm text-text disabled:cursor-not-allowed disabled:opacity-50',
    className,
  )}
  onclick={() => {
    checked = !checked;
    onchange?.(checked);
  }}
>
  <span
    aria-hidden="true"
    class={cx(
      'relative h-5 w-9 shrink-0 rounded-full transition-colors',
      checked ? 'bg-accent' : 'bg-surface-active',
    )}
  >
    <span
      class={cx(
        'absolute top-0.5 size-4 rounded-full bg-surface-raised shadow-sm transition-transform',
        checked ? 'translate-x-[1.125rem]' : 'translate-x-0.5',
      )}
    ></span>
  </span>
  {label}
</button>
