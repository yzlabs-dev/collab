<!--
  MobileSearch: full-screen search sheet opened from the mobile top bar.
  Keyboard: Esc closes, focus starts in the search field and returns to the
  trigger through the dialog primitive.
-->
<script lang="ts">
  import SearchBox from '$lib/features/search/SearchBox.svelte';
  import { Dialog as DialogPrimitive } from 'bits-ui';
  import { X } from 'lucide-svelte';

  export interface MobileSearchProps {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
  }

  let { open = $bindable(false), onOpenChange }: MobileSearchProps = $props();
</script>

<DialogPrimitive.Root bind:open {onOpenChange}>
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay class="fixed inset-0 z-40 bg-overlay" />
    <DialogPrimitive.Content
      class="fixed inset-0 z-50 flex flex-col bg-bg p-4 pt-[max(1rem,env(safe-area-inset-top))]"
    >
      <DialogPrimitive.Title class="sr-only">Search</DialogPrimitive.Title>
      <div class="mb-3 flex items-center justify-between">
        <p class="text-sm font-semibold text-text">Search</p>
        <DialogPrimitive.Close
          aria-label="Close search"
          class="grid size-10 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text"
        >
          <X size={18} aria-hidden="true" />
        </DialogPrimitive.Close>
      </div>
      <SearchBox autofocus />
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
</DialogPrimitive.Root>
