<!--
  Sheet: full-height side drawer built on the dialog primitive.
  Keyboard: Esc closes, focus is trapped, focus returns to the trigger.
  Usage: <Sheet bind:open title="Filters">...</Sheet>
-->
<script lang="ts">
  import { Dialog as DialogPrimitive } from 'bits-ui';
  import { X } from 'lucide-svelte';
  import type { Snippet } from 'svelte';
  import { cx } from '$lib/utils/classes';

  export interface SheetProps {
    open?: boolean;
    title: string;
    side?: 'left' | 'right';
    trigger?: Snippet;
    children?: Snippet;
    class?: string;
    /** Width utility for the panel; defaults to 24rem. */
    widthClass?: string;
    /** Padding utility for the panel; defaults to 1.5rem. */
    paddingClass?: string;
    onOpenChange?: (open: boolean) => void;
  }

  let {
    open = $bindable(false),
    title,
    side = 'right',
    trigger,
    children,
    class: className = '',
    widthClass = 'w-[min(24rem,100vw)]',
    paddingClass = 'p-6',
    onOpenChange,
  }: SheetProps = $props();
</script>

<DialogPrimitive.Root bind:open {onOpenChange}>
  {#if trigger}
    <DialogPrimitive.Trigger class="text-sm text-accent-fg underline-offset-2 hover:underline">
      {@render trigger()}
    </DialogPrimitive.Trigger>
  {/if}
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay class="fixed inset-0 z-40 bg-overlay" />
    <DialogPrimitive.Content
      class={cx(
        'fixed inset-y-0 z-50 flex flex-col border-line bg-surface-raised shadow-md',
        widthClass,
        paddingClass,
        side === 'right' ? 'right-0 border-l' : 'left-0 border-r',
        className,
      )}
    >
      <DialogPrimitive.Title class="pr-8 text-lg font-semibold text-text">
        {title}
      </DialogPrimitive.Title>
      <div class="mt-4 flex-1 overflow-y-auto">{@render children?.()}</div>
      <DialogPrimitive.Close
        aria-label="Close panel"
        class="absolute right-4 top-4 grid size-8 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text coarse:size-10"
      >
        <X size={18} aria-hidden="true" />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
</DialogPrimitive.Root>
