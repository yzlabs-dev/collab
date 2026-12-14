<!--
  Popover: anchored floating panel on bits-ui. Keyboard: Enter/Space opens,
  Esc closes, focus returns to the trigger.
  Usage: <Popover label="Filters" bind:open>{#snippet trigger()}...{/snippet}...</Popover>
-->
<script lang="ts">
  import { Popover as PopoverPrimitive } from 'bits-ui';
  import { cx } from '$lib/utils/classes';
  import type { Snippet } from 'svelte';

  export interface PopoverProps {
    open?: boolean;
    /** Accessible name for the panel. */
    label?: string;
    trigger?: Snippet;
    children?: Snippet;
    class?: string;
    triggerClass?: string;
    /** Use `triggerClass` as the full trigger styling instead of adding to the default field look. */
    unstyledTrigger?: boolean;
  }

  let {
    open = $bindable(false),
    label,
    trigger,
    children,
    class: className = '',
    triggerClass = '',
    unstyledTrigger = false,
  }: PopoverProps = $props();
</script>

<PopoverPrimitive.Root bind:open>
  <PopoverPrimitive.Trigger
    class={unstyledTrigger
      ? triggerClass
      : cx(
          'inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm text-text hover:bg-surface-hover coarse:h-11',
          triggerClass,
        )}
  >
    {@render trigger?.()}
  </PopoverPrimitive.Trigger>
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      sideOffset={6}
      role="dialog"
      aria-label={label}
      class={cx(
        'z-50 w-72 rounded-lg border border-line bg-surface-raised p-3 text-sm text-text shadow-md',
        className,
      )}
    >
      {@render children?.()}
    </PopoverPrimitive.Content>
  </PopoverPrimitive.Portal>
</PopoverPrimitive.Root>
