<!--
  Tabs: bits-ui tabs. Keyboard: Left/Right move between tabs, Home/End jump.
  Usage: <Tabs value="one" items={[{ value: 'one', label: 'One', content: '...' }]} />
-->
<script lang="ts">
  import { Tabs as TabsPrimitive } from 'bits-ui';
  import { cx } from '$lib/utils/classes';
  import type { Snippet } from 'svelte';

  export interface TabItem {
    value: string;
    label: string;
    content?: string;
  }

  export interface TabsProps {
    value?: string;
    items: TabItem[];
    panel?: Snippet<[string]>;
    class?: string;
  }

  let { value = $bindable(''), items, panel, class: className = '' }: TabsProps = $props();
</script>

<TabsPrimitive.Root bind:value class={className}>
  <TabsPrimitive.List class="flex gap-1 border-b border-border">
    {#each items as item (item.value)}
      <TabsPrimitive.Trigger
        value={item.value}
        class={cx(
          'min-h-11 rounded-t-md px-3 text-sm text-text-muted',
          'data-[state=active]:border-b-2 data-[state=active]:border-accent data-[state=active]:text-text',
        )}
      >
        {item.label}
      </TabsPrimitive.Trigger>
    {/each}
  </TabsPrimitive.List>
  {#each items as item (item.value)}
    <TabsPrimitive.Content value={item.value} class="pt-3 text-sm text-text">
      {#if panel}
        {@render panel(item.value)}
      {:else}
        {item.content}
      {/if}
    </TabsPrimitive.Content>
  {/each}
</TabsPrimitive.Root>
