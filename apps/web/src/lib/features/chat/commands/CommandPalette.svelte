<!--
  CommandPalette: combobox listbox for the `/` composer shortcut. The focused
  textarea owns the combobox semantics; this component exposes the active
  option id and renders the shared registry usage so the server and the client
  never drift.
-->
<script lang="ts">
  import type { CommandDefinition } from '@collab/shared';

  export interface CommandPaletteProps {
    options: readonly CommandDefinition<unknown>[];
    listId: string;
    activeId: string;
    onselect: (command: CommandDefinition<unknown>) => void;
    onhover: (index: number) => void;
  }

  let { options, listId, activeId, onselect, onhover }: CommandPaletteProps = $props();

  const activeIndex = $derived(
    options.findIndex((command) => `${listId}-option-${command.name}` === activeId),
  );

  const announcement = $derived(
    `${options.length} command${options.length === 1 ? '' : 's'} available`,
  );
</script>

<div
  class="absolute inset-x-0 bottom-full z-20 mb-1 rounded-md border border-border bg-surface shadow-lg"
>
  <div id={listId} role="listbox" aria-label="Slash commands" class="max-h-72 overflow-y-auto p-1">
    {#if options.length === 0}
      <p class="px-2 py-1 text-sm text-text-muted">No commands for this conversation.</p>
    {:else}
      {#each options as command, index (command.name)}
        <div
          id={`${listId}-option-${command.name}`}
          role="option"
          tabindex="-1"
          aria-selected={index === activeIndex}
          class="cursor-pointer rounded-sm px-2 py-1.5 text-sm text-text aria-selected:bg-surface-raised"
          onmousedown={(event) => event.preventDefault()}
          onclick={() => onselect(command)}
          onmouseenter={() => onhover(index)}
          onkeydown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') onselect(command);
          }}
        >
          <div class="flex flex-wrap items-baseline gap-2">
            <span class="font-mono font-medium text-accent">/{command.name}</span>
            <span class="text-text-muted">{command.description}</span>
          </div>
          <p class="mt-0.5 font-mono text-xs text-text-muted">{command.usage}</p>
        </div>
      {/each}
    {/if}
  </div>
  <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
</div>
