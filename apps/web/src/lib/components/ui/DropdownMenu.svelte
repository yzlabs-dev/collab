<!--
  DropdownMenu: bits-ui menu. Keyboard: Enter/Space opens, arrows move, Enter selects, Esc closes.
  Usage: <DropdownMenu label="Actions" items={[{ label: 'Rename', onSelect: rename }]} />
-->
<script lang="ts">
  import { DropdownMenu as Menu } from 'bits-ui';
  import { ChevronDown } from 'lucide-svelte';
  import type { Snippet } from 'svelte';

  export interface MenuItem {
    label: string;
    onSelect?: (event: Event) => void;
    disabled?: boolean;
  }

  export interface DropdownMenuProps {
    label: string;
    /** Accessible name when `trigger` replaces the visible label. */
    triggerLabel?: string;
    items: MenuItem[];
    trigger?: Snippet;
    class?: string;
  }

  let { label, triggerLabel, items, trigger, class: className = '' }: DropdownMenuProps = $props();
</script>

<Menu.Root>
  <Menu.Trigger
    aria-label={triggerLabel}
    class="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm text-text hover:bg-surface-raised"
  >
    {#if trigger}
      {@render trigger()}
    {:else}
      {label}
      <ChevronDown size={16} aria-hidden="true" />
    {/if}
  </Menu.Trigger>
  <Menu.Portal>
    <Menu.Content
      class={className ||
        'z-50 min-w-44 rounded-md border border-border bg-surface-raised p-1 shadow-md'}
    >
      {#each items as item (item.label)}
        <Menu.Item
          disabled={item.disabled}
          onSelect={item.onSelect}
          class="flex min-h-10 cursor-pointer items-center rounded-sm px-3 text-sm text-text data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-surface"
        >
          {item.label}
        </Menu.Item>
      {/each}
    </Menu.Content>
  </Menu.Portal>
</Menu.Root>
