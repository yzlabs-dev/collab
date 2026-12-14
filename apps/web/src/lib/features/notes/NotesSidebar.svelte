<!--
  NotesSidebar: notes header, live filter, scope segmented control, recent
  notes and the unified tree. On mobile the tree is the whole screen and the
  floating "+" offers New note / New folder.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import { FolderPlus, Plus, Search, X } from 'lucide-svelte';
  import type { NoteListItemDto } from '@collab/shared';
  import NotesTree, { type NotesTreeProps } from './NotesTree.svelte';

  export interface NotesSegment {
    value: string;
    label: string;
  }

  export interface NotesSidebarProps {
    title: string;
    filter: string;
    segment: string;
    segments: NotesSegment[];
    recent: NoteListItemDto[];
    tree: NotesTreeProps;
    sort: 'title' | 'updated';
    readOnly?: boolean;
    onsegment: (value: string) => void;
    onnewnote: () => void;
    onnewfolder: () => void;
    oncollapseall: () => void;
    onsort: (sort: 'title' | 'updated') => void;
    onopen: (note: NoteListItemDto) => void;
  }

  let {
    title,
    filter = $bindable(''),
    segment,
    segments,
    recent,
    tree,
    sort,
    readOnly = false,
    onsegment,
    onnewnote,
    onnewfolder,
    oncollapseall,
    onsort,
    onopen,
  }: NotesSidebarProps = $props();

  let mobileCreateOpen = $state(false);

  function create(kind: 'note' | 'folder'): void {
    mobileCreateOpen = false;
    if (kind === 'note') onnewnote();
    else onnewfolder();
  }
</script>

<div class="flex h-full min-h-0 flex-col bg-surface" aria-label="Notes navigation">
  <header class="hidden h-12 shrink-0 items-center gap-1.5 border-b border-line px-3 lg:flex">
    <h1 class="min-w-0 flex-1 truncate text-sm font-semibold text-text">{title}</h1>
    <IconButton label="New note" onclick={onnewnote} disabled={readOnly}>
      <Plus size={17} aria-hidden="true" />
    </IconButton>
    <IconButton label="New folder" onclick={onnewfolder} disabled={readOnly}>
      <FolderPlus size={17} aria-hidden="true" />
    </IconButton>
    <DropdownMenu
      label="Notes actions"
      triggerLabel="Notes options"
      items={[
        { label: 'Collapse all', onSelect: oncollapseall },
        {
          label: sort === 'title' ? 'Sort by last edited' : 'Sort by title',
          onSelect: () => onsort(sort === 'title' ? 'updated' : 'title'),
        },
      ]}
      class="w-48"
      unstyledTrigger
      triggerClass="inline-grid size-8 shrink-0 place-items-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text coarse:size-10"
    >
      {#snippet trigger()}
        <span class="text-lg leading-none" aria-hidden="true">⋯</span>
      {/snippet}
    </DropdownMenu>
  </header>

  <div class="shrink-0 space-y-2 px-2 py-2">
    <div class="relative">
      <Search
        size={15}
        aria-hidden="true"
        class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted"
      />
      <input
        type="search"
        value={filter}
        oninput={(event) => (filter = event.currentTarget.value)}
        onkeydown={(event) => {
          if (event.key === 'Escape') filter = '';
        }}
        placeholder="Filter…"
        aria-label="Filter notes"
        class="h-8 w-full rounded-md border border-border bg-surface-raised pl-8 pr-7 text-sm text-text placeholder:text-text-subtle focus-visible:border-border-strong focus-visible:outline-none coarse:h-11"
      />
      {#if filter}
        <button
          type="button"
          class="absolute right-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-text-muted hover:bg-surface-hover hover:text-text"
          aria-label="Clear filter"
          onclick={() => (filter = '')}
        >
          <X size={13} aria-hidden="true" />
        </button>
      {/if}
    </div>

    <div
      class="grid gap-0.5 rounded-md bg-surface-active p-0.5"
      style={`grid-template-columns:repeat(${segments.length},minmax(0,1fr))`}
      role="group"
      aria-label="Notes scope"
    >
      {#each segments as item (item.value)}
        <button
          type="button"
          aria-pressed={segment === item.value}
          class="h-7 rounded px-1.5 text-xs font-medium text-text-muted aria-pressed:bg-surface-raised aria-pressed:text-text"
          onclick={() => onsegment(item.value)}
        >
          {item.label}
        </button>
      {/each}
    </div>
  </div>

  <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
    {#if !filter && recent.length > 0}
      <section aria-labelledby="notes-recent" class="mb-2">
        <h2
          id="notes-recent"
          class="px-1 py-1 text-[11px] font-medium uppercase tracking-wide text-text-muted"
        >
          Recent
        </h2>
        <ul class="list-none space-y-px p-0">
          {#each recent as item (item.id)}
            <li>
              <button
                type="button"
                class="flex h-7 w-full items-center gap-2 truncate rounded-md px-1.5 text-left text-sm text-text-muted hover:bg-surface-hover hover:text-text coarse:h-11"
                onclick={() => onopen(item)}
              >
                <span class="min-w-0 flex-1 truncate">{item.title}</span>
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <NotesTree {...tree} />

    {#if tree.notes.length === 0 && !tree.folders.length}
      <div class="px-2 py-6 text-center text-sm text-text-muted">
        Create your first note to get started.
      </div>
    {:else if tree.notes.length === 0}
      <p class="px-2 py-4 text-sm text-text-muted">
        {filter ? 'No notes match this filter.' : 'No notes yet.'}
      </p>
    {/if}
  </div>

  <div class="fixed bottom-20 right-4 lg:hidden">
    <Button
      size="lg"
      class="size-12 rounded-full p-0 shadow-md"
      aria-label="Create in notes"
      onclick={() => (mobileCreateOpen = true)}
      disabled={readOnly}
    >
      <Plus size={22} aria-hidden="true" />
    </Button>
  </div>

  <Dialog bind:open={mobileCreateOpen} title="Create" description="Add to the current scope.">
    <div class="flex flex-col gap-2">
      <Button onclick={() => create('note')}>New note</Button>
      <Button variant="secondary" onclick={() => create('folder')}>New folder</Button>
    </div>
  </Dialog>
</div>
