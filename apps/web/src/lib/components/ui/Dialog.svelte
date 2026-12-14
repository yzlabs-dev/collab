<!--
  Dialog: modal built on bits-ui. Keyboard: Esc closes, Tab is trapped, focus
  returns to the trigger. On mobile (< lg) with `mobileSheet`, it becomes a
  bottom sheet; the behavior and focus handling are identical.
  Usage: <Dialog bind:open title="Rename" description="Choose a name.">...</Dialog>
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import { Dialog as DialogPrimitive } from 'bits-ui';
  import { X } from 'lucide-svelte';
  import type { Snippet } from 'svelte';

  export interface DialogProps {
    open?: boolean;
    title: string;
    description?: string;
    trigger?: Snippet;
    children?: Snippet;
    class?: string;
    /** Bottom sheet under `lg`; forms should keep this on. */
    mobileSheet?: boolean;
  }

  let {
    open = $bindable(false),
    title,
    description,
    trigger,
    children,
    class: className = '',
    mobileSheet = true,
  }: DialogProps = $props();
</script>

<DialogPrimitive.Root bind:open>
  {#if trigger}
    <DialogPrimitive.Trigger class="text-sm text-accent-fg underline-offset-2 hover:underline">
      {@render trigger()}
    </DialogPrimitive.Trigger>
  {/if}
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay class="fixed inset-0 z-40 bg-overlay" />
    <DialogPrimitive.Content
      class={cx(
        'fixed left-1/2 top-1/2 z-50 w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2',
        'rounded-xl border border-line bg-surface-raised p-6 shadow-md',
        mobileSheet &&
          'max-lg:bottom-0 max-lg:left-0 max-lg:top-auto max-lg:max-h-[90dvh] max-lg:w-full max-lg:translate-x-0 max-lg:translate-y-0 max-lg:overflow-y-auto max-lg:rounded-b-none max-lg:rounded-t-2xl',
        className,
      )}
    >
      {#if mobileSheet}
        <div
          class="mx-auto mb-4 h-1 w-10 rounded-full bg-surface-active lg:hidden"
          aria-hidden="true"
        ></div>
      {/if}
      <DialogPrimitive.Title class="pr-8 text-lg font-semibold text-text">
        {title}
      </DialogPrimitive.Title>
      {#if description}
        <DialogPrimitive.Description class="mt-1 text-sm text-text-muted">
          {description}
        </DialogPrimitive.Description>
      {/if}
      <div class="mt-4">{@render children?.()}</div>
      <DialogPrimitive.Close
        aria-label="Close dialog"
        class="absolute right-4 top-4 grid size-8 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text coarse:size-10"
      >
        <X size={18} aria-hidden="true" />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
</DialogPrimitive.Root>
