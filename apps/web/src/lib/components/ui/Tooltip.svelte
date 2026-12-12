<!--
  Tooltip: bits-ui tooltip. Keyboard: shows on focus, Esc hides.
  Usage: <Tooltip content="Search"><button>...</button></Tooltip>
-->
<script lang="ts">
  import { Tooltip as TooltipPrimitive } from 'bits-ui';
  import type { Snippet } from 'svelte';

  export interface TooltipProps {
    content: string;
    open?: boolean;
    trigger?: Snippet;
    children?: Snippet;
  }

  let { content, open = $bindable(false), trigger, children }: TooltipProps = $props();
</script>

<TooltipPrimitive.Provider>
  <TooltipPrimitive.Root bind:open>
    <TooltipPrimitive.Trigger>
      {#if trigger}
        {@render trigger()}
      {:else}
        {@render children?.()}
      {/if}
    </TooltipPrimitive.Trigger>
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={6}
        class="z-50 rounded-md border border-border bg-surface-raised px-2 py-1 text-xs text-text shadow-sm"
      >
        {content}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  </TooltipPrimitive.Root>
</TooltipPrimitive.Provider>
