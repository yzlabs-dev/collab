<!--
  CommandPalette: combobox listbox for the `/` composer shortcut. The focused
  textarea owns the combobox semantics; this component exposes the active
  option id and renders the shared registry usage so the server and the client
  never drift.
-->
<script lang="ts">
  import type { CommandDefinition } from '@collab/shared';
  import { Command } from 'lucide-svelte';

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
  class="absolute bottom-full left-0 z-20 mb-1 w-80 max-w-[calc(100vw-1rem)] rounded-lg border border-line bg-surface-raised p-1 shadow-md"
>
  <div
    class="flex items-center gap-1.5 px-2 pb-0.5 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-text-muted"
    aria-hidden="true"
  >
    <Command size={12} />
    Commands
  </div>
  <div
    id={listId}
    role="listbox"
    aria-label="Slash commands"
    class="max-h-64 overflow-y-auto p-0.5"
  >
    {#if options.length === 0}
      <p class="px-2 py-1.5 text-sm text-text-muted">No commands for this conversation.</p>
    {:else}
      {#each options as command, index (command.name)}
        <div
          id={`${listId}-option-${command.name}`}
          role="option"
          tabindex="-1"
          aria-selected={index === activeIndex}
          class="cursor-pointer rounded-md px-2 py-1.5 text-sm text-text aria-selected:bg-surface-active"
          onmousedown={(event) => event.preventDefault()}
          onclick={() => onselect(command)}
          onmouseenter={() => onhover(index)}
          onkeydown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') onselect(command);
          }}
        >
          <div class="flex items-baseline gap-2">
            <span class="font-mono text-sm font-medium text-accent-fg">/{command.name}</span>
            <span class="min-w-0 flex-1 truncate text-xs text-text-muted">
              {command.description}
            </span>
          </div>
          <p class="mt-0.5 truncate font-mono text-[11px] text-text-subtle">{command.usage}</p>
        </div>
      {/each}
    {/if}
  </div>
  <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
</div>
