<!--
  Dialog: modal built on bits-ui. Keyboard: Esc closes, Tab is trapped, focus returns to trigger.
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
  }

  let {
    open = $bindable(false),
    title,
    description,
    trigger,
    children,
    class: className = '',
  }: DialogProps = $props();
</script>

<DialogPrimitive.Root bind:open>
  {#if trigger}
    <DialogPrimitive.Trigger class="text-sm text-accent underline-offset-2 hover:underline">
      {@render trigger()}
    </DialogPrimitive.Trigger>
  {/if}
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay class="fixed inset-0 z-40 bg-overlay" />
    <DialogPrimitive.Content
      class={cx(
        'fixed left-1/2 top-1/2 z-50 w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-surface-raised p-6 shadow-md',
        className,
      )}
    >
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
        class="absolute right-4 top-4 grid size-11 place-items-center rounded-md text-text-muted hover:bg-surface hover:text-text"
      >
        <X size={18} aria-hidden="true" />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
</DialogPrimitive.Root>
