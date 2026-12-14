<!--
  DropdownMenu: bits-ui menu. Keyboard: Enter/Space opens, arrows move, Enter selects, Esc closes.
  Usage: <DropdownMenu label="Actions" items={[{ label: 'Rename', onSelect: rename }]} />
-->
<script lang="ts">
  import { DropdownMenu as Menu } from 'bits-ui';
  import { ChevronDown } from 'lucide-svelte';
  import { cx } from '$lib/utils/classes';
  import type { IconProps } from 'lucide-svelte';
  import type { Snippet, SvelteComponentTyped } from 'svelte';

  export interface MenuItem {
    label: string;
    onSelect?: (event: Event) => void;
    disabled?: boolean;
    /** Optional 16px leading icon. */
    icon?: typeof SvelteComponentTyped<IconProps>;
  }

  export interface DropdownMenuProps {
    label: string;
    /** Accessible name when `trigger` replaces the visible label. */
    triggerLabel?: string;
    items: MenuItem[];
    trigger?: Snippet;
    footer?: Snippet;
    onOpenChange?: (open: boolean) => void;
    class?: string;
    /** Overrides the default bordered trigger (icon-only menu buttons). */
    triggerClass?: string;
    /** Use `triggerClass` as the full trigger styling instead of adding to the default field look. */
    unstyledTrigger?: boolean;
  }

  let {
    label,
    triggerLabel,
    items,
    trigger,
    footer,
    onOpenChange,
    class: className = '',
    triggerClass = '',
    unstyledTrigger = false,
  }: DropdownMenuProps = $props();

  let open = $state(false);
  let reportedOpen: boolean | null = null;

  $effect(() => {
    if (reportedOpen === null) {
      reportedOpen = open;
      return;
    }
    if (reportedOpen === open) return;
    reportedOpen = open;
    onOpenChange?.(open);
  });
</script>

<Menu.Root bind:open>
  <Menu.Trigger
    aria-label={triggerLabel}
    class={unstyledTrigger
      ? triggerClass
      : cx(
          'inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm text-text hover:bg-surface-hover coarse:h-11',
          triggerClass,
        )}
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
      class={cx(
        'z-50 min-w-44 rounded-lg border border-line bg-surface-raised p-1 shadow-md',
        className,
      )}
    >
      {#each items as item (item.label)}
        <Menu.Item
          disabled={item.disabled}
          onSelect={item.onSelect}
          class="flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm text-text data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-surface-hover"
        >
          {#if item.icon}
            {@const Icon = item.icon}
            <Icon size={16} aria-hidden="true" />
          {/if}
          {item.label}
        </Menu.Item>
      {/each}
      {#if footer}
        <div class="mt-1 border-t border-line px-2.5 py-2">{@render footer()}</div>
      {/if}
    </Menu.Content>
  </Menu.Portal>
</Menu.Root>
