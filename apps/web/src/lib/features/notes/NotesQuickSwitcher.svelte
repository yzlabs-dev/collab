<!--
  NotesQuickSwitcher: Ctrl/Cmd+O palette over note titles and folder paths.
  Empty query lists recently edited notes first. Arrow keys and Enter open.
-->
<script lang="ts">
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import type { FolderDto, NoteListItemDto } from '@collab/shared';

  export interface NotesQuickSwitcherProps {
    open: boolean;
    notes: NoteListItemDto[];
    folders: FolderDto[];
    onopen: (note: NoteListItemDto) => void;
    onclose: () => void;
  }

  let {
    open = $bindable(false),
    notes,
    folders,
    onopen,
    onclose,
  }: NotesQuickSwitcherProps = $props();

  let query = $state('');
  let activeIndex = $state(0);

  const byId = $derived(new Map(folders.map((folder) => [folder.id, folder])));

  function folderPath(folderId: string | null): string {
    const parts: string[] = [];
    let current = folderId ? byId.get(folderId) : undefined;
    while (current) {
      parts.unshift(current.name);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return parts.join(' / ');
  }

  const results = $derived.by(() => {
    const term = query.trim().toLowerCase();
    const pool = term
      ? notes.filter(
          (note) =>
            note.title.toLowerCase().includes(term) ||
            folderPath(note.folderId).toLowerCase().includes(term),
        )
      : [...notes].sort((a, b) => b.updatedAt - a.updatedAt);
    return pool.slice(0, 30);
  });

  $effect(() => {
    const isOpen = open;
    if (!isOpen) return;
    query = '';
    activeIndex = 0;
  });

  $effect(() => {
    if (activeIndex >= results.length) activeIndex = Math.max(0, results.length - 1);
  });

  function choose(note: NoteListItemDto | undefined): void {
    if (!note) return;
    onopen(note);
    open = false;
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (results.length > 0) activeIndex = (activeIndex + 1) % results.length;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length > 0) activeIndex = (activeIndex - 1 + results.length) % results.length;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      open = false;
      onclose();
    }
  }
</script>

<Dialog
  bind:open
  title="Quick switcher"
  description="Jump to a note by title or folder."
  class="max-w-lg"
>
  <div class="space-y-2">
    <Input
      bind:value={query}
      label="Search notes"
      placeholder="Type a note title…"
      autocomplete="off"
      autofocus
      oninput={() => (activeIndex = 0)}
      onkeydown={onKeydown}
    />
    <ul
      role="listbox"
      aria-label="Matching notes"
      class="max-h-72 list-none space-y-0.5 overflow-y-auto p-0"
    >
      {#if results.length === 0}
        <li class="px-2 py-3 text-sm text-text-muted">No notes match that search.</li>
      {:else}
        {#each results as note, index (note.id)}
          <li>
            <button
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-text aria-selected:bg-surface-active hover:bg-surface-hover"
              onclick={() => choose(note)}
              onmouseenter={() => (activeIndex = index)}
            >
              <span class="min-w-0 flex-1 truncate">{note.title}</span>
              {#if note.folderId}
                <span class="shrink-0 truncate text-xs text-text-muted">
                  {folderPath(note.folderId)}
                </span>
              {/if}
            </button>
          </li>
        {/each}
      {/if}
    </ul>
  </div>
</Dialog>
