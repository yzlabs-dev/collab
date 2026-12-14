<!--
  NotesTree: one unified ARIA tree for folders and notes. Folders expand, notes
  open. Keyboard: arrows, Home/End, `*` expands siblings, F2 renames, Enter
  opens/toggles, and every row menu repeats the drag actions.
-->
<script lang="ts">
  import DropdownMenu, { type MenuItem } from '$lib/components/ui/DropdownMenu.svelte';
  import { cx } from '$lib/utils/classes';
  import type { FolderDto, NoteListItemDto } from '@collab/shared';
  import {
    ChevronRight,
    FileText,
    Folder,
    FolderOpen,
    Lock,
    MoreHorizontal,
    Plus,
  } from 'lucide-svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { tick } from 'svelte';

  export interface NotesTreeProps {
    folders: FolderDto[];
    notes: NoteListItemDto[];
    selectedNoteId: string | null;
    filter: string;
    readOnly?: boolean;
    sort?: 'title' | 'updated';
    expanded: string[];
    onexpand: (ids: string[]) => void;
    onopen: (note: NoteListItemDto) => void;
    onnewnote: (folderId: string | null) => void;
    onnewfolder: (folderId: string | null) => void;
    onmovefolder: (folder: FolderDto) => void;
    ondeletefolder: (folder: FolderDto) => void;
    onmovenote: (note: NoteListItemDto) => void;
    ondeletenote: (note: NoteListItemDto) => void;
    onpublish: (note: NoteListItemDto) => void;
    onrename: (kind: 'folder' | 'note', id: string, name: string) => Promise<void>;
    onmove: (kind: 'folder' | 'note', id: string, destination: string | null) => Promise<void>;
    oninvalid?: (message: string) => void;
  }

  interface Row {
    key: string;
    kind: 'folder' | 'note';
    id: string;
    name: string;
    parentId: string | null;
    level: number;
    hasChildren: boolean;
    expanded: boolean;
    count: number;
    folder?: FolderDto;
    note?: NoteListItemDto;
  }

  let {
    folders,
    notes,
    selectedNoteId,
    filter,
    readOnly = false,
    sort = 'title',
    expanded,
    onexpand,
    onopen,
    onnewnote,
    onnewfolder,
    onmovefolder,
    ondeletefolder,
    onmovenote,
    ondeletenote,
    onpublish,
    onrename,
    onmove,
    oninvalid,
  }: NotesTreeProps = $props();

  let focusedId = $state<string | null>(null);
  let treeElement = $state<HTMLElement | null>(null);
  let renamingId = $state<string | null>(null);
  let renameValue = $state('');
  let renameBusy = $state(false);
  let dropTarget = $state<string | null>(null);
  let dragging = $state<Row | null>(null);
  let openMenuId = $state<string | null>(null);
  let contextMenu = $state<{ row: Row; x: number; y: number } | null>(null);
  let expandTimer: ReturnType<typeof setTimeout> | null = null;
  let typeahead = '';
  let typeaheadTimer: ReturnType<typeof setTimeout> | null = null;

  const query = $derived(filter.trim().toLowerCase());
  const sortedFolders = $derived([...folders].sort((a, b) => a.name.localeCompare(b.name)));

  function childrenOf(parentId: string | null): FolderDto[] {
    return sortedFolders.filter((folder) => folder.parentId === parentId);
  }

  function notesIn(folderId: string | null): NoteListItemDto[] {
    return notes
      .filter((note) => note.folderId === folderId)
      .sort((a, b) =>
        sort === 'title' ? a.title.localeCompare(b.title) : b.updatedAt - a.updatedAt,
      );
  }

  function folderSubtreeIds(rootId: string): string[] {
    const ids = [rootId];
    for (const folder of folders) {
      if (folder.parentId && ids.includes(folder.parentId)) ids.push(folder.id);
    }
    return ids;
  }

  function matches(note: NoteListItemDto): boolean {
    return !query || note.title.toLowerCase().includes(query);
  }

  function folderVisible(folder: FolderDto): boolean {
    if (!query) return true;
    if (folder.name.toLowerCase().includes(query)) return true;
    const ids = folderSubtreeIds(folder.id);
    return notes.some(
      (note) => note.folderId !== null && ids.includes(note.folderId) && matches(note),
    );
  }

  const forcedExpanded = $derived.by(() => {
    if (!query) return new SvelteSet<string>();
    const open = new SvelteSet<string>();
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    for (const note of notes) {
      if (!matches(note) || !note.folderId) continue;
      let current: FolderDto | undefined = byId.get(note.folderId);
      while (current) {
        open.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
    }
    for (const folder of folders) {
      if (!folderVisible(folder) || !folder.name.toLowerCase().includes(query)) continue;
      let current: FolderDto | undefined = folder;
      while (current) {
        open.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
    }
    return open;
  });

  const rows = $derived.by((): Row[] => {
    const output: Row[] = [];
    const isOpen = (id: string): boolean => expanded.includes(id) || forcedExpanded.has(id);

    function walk(parentId: string | null, level: number): void {
      for (const folder of childrenOf(parentId)) {
        if (!folderVisible(folder)) continue;
        const childFolders = childrenOf(folder.id).filter(folderVisible);
        const childNotes = notesIn(folder.id).filter(matches);
        const open = isOpen(folder.id);
        output.push({
          key: `folder:${folder.id}`,
          kind: 'folder',
          id: folder.id,
          name: folder.name,
          parentId,
          level,
          hasChildren: childFolders.length > 0 || childNotes.length > 0,
          expanded: open,
          count: childNotes.length,
          folder,
        });
        if (open) {
          walk(folder.id, level + 1);
          for (const note of childNotes) {
            output.push({
              key: `note:${note.id}`,
              kind: 'note',
              id: note.id,
              name: note.title,
              parentId: folder.id,
              level: level + 1,
              hasChildren: false,
              expanded: false,
              count: 0,
              note,
            });
          }
        }
      }
    }

    walk(null, 1);
    for (const note of notesIn(null).filter(matches)) {
      output.push({
        key: `note:${note.id}`,
        kind: 'note',
        id: note.id,
        name: note.title,
        parentId: null,
        level: 1,
        hasChildren: false,
        expanded: false,
        count: 0,
        note,
      });
    }
    return output;
  });

  const activeId = $derived(
    rows.some((row) => row.id === (focusedId ?? selectedNoteId))
      ? (focusedId ?? selectedNoteId)
      : (rows[0]?.id ?? null),
  );

  function toggle(id: string): void {
    onexpand(expanded.includes(id) ? expanded.filter((value) => value !== id) : [...expanded, id]);
  }

  async function focusRow(id: string): Promise<void> {
    focusedId = id;
    await tick();
    treeElement?.querySelector<HTMLElement>(`[data-tree-id="${CSS.escape(id)}"]`)?.focus();
  }

  function activate(row: Row): void {
    if (row.kind === 'note' && row.note) onopen(row.note);
    else if (row.kind === 'folder') toggle(row.id);
  }

  function onRowKeydown(event: KeyboardEvent, row: Row): void {
    if (event.target !== event.currentTarget) return;
    const index = rows.findIndex((item) => item.key === row.key);
    if (index === -1) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (rows[index + 1]) void focusRow(rows[index + 1]!.id);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (rows[index - 1]) void focusRow(rows[index - 1]!.id);
        break;
      case 'Home':
        event.preventDefault();
        if (rows[0]) void focusRow(rows[0].id);
        break;
      case 'End':
        event.preventDefault();
        if (rows.at(-1)) void focusRow(rows.at(-1)!.id);
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (row.kind === 'folder' && row.hasChildren) {
          if (!row.expanded) toggle(row.id);
          else if (rows[index + 1]) void focusRow(rows[index + 1]!.id);
        }
        break;
      case 'ArrowLeft':
        event.preventDefault();
        if (row.kind === 'folder' && row.expanded) toggle(row.id);
        else if (row.parentId) void focusRow(row.parentId);
        break;
      case '*': {
        event.preventDefault();
        const siblings = rows.filter(
          (item) => item.kind === 'folder' && item.parentId === row.parentId,
        );
        const ids = new SvelteSet(expanded);
        for (const sibling of siblings) if (sibling.hasChildren) ids.add(sibling.id);
        onexpand([...ids]);
        break;
      }
      case 'F2':
        event.preventDefault();
        startRename(row);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        activate(row);
        break;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          typeahead += event.key.toLowerCase();
          if (typeaheadTimer) clearTimeout(typeaheadTimer);
          typeaheadTimer = setTimeout(() => (typeahead = ''), 600);
          const match = rows.find(
            (item) => item.id !== row.id && item.name.toLowerCase().startsWith(typeahead),
          );
          if (match) void focusRow(match.id);
        }
    }
  }

  function startRename(row: Row): void {
    if (readOnly) return;
    renamingId = row.id;
    renameValue = row.name;
    contextMenu = null;
    queueMicrotask(() => {
      const input = treeElement?.querySelector<HTMLInputElement>('[data-rename-input]');
      input?.focus();
      input?.select();
    });
  }

  async function saveRename(row: Row): Promise<void> {
    const value = renameValue.trim();
    if (!value || value === row.name) {
      renamingId = null;
      return;
    }
    renameBusy = true;
    try {
      await onrename(row.kind, row.id, value);
      renamingId = null;
    } finally {
      renameBusy = false;
    }
  }

  function cancelRename(): void {
    renamingId = null;
  }

  function menuItems(row: Row): MenuItem[] {
    if (readOnly) return [];
    if (row.kind === 'folder' && row.folder) {
      return [
        { label: 'New note here', onSelect: () => onnewnote(row.id) },
        { label: 'New subfolder', onSelect: () => onnewfolder(row.id) },
        { label: 'Rename', onSelect: () => startRename(row) },
        { label: 'Move to…', onSelect: () => onmovefolder(row.folder!) },
        { label: 'Delete', onSelect: () => ondeletefolder(row.folder!) },
      ];
    }
    if (!row.note) return [];
    const items: MenuItem[] = [
      { label: 'Rename', onSelect: () => startRename(row) },
      { label: 'Move to…', onSelect: () => onmovenote(row.note!) },
    ];
    if (row.note.visibility === 'private') {
      items.push({ label: 'Make public', onSelect: () => onpublish(row.note!) });
    }
    items.push({ label: 'Delete', onSelect: () => ondeletenote(row.note!) });
    return items;
  }

  function highlightParts(text: string): { text: string; match: boolean }[] {
    if (!query) return [{ text, match: false }];
    const lower = text.toLowerCase();
    const parts: { text: string; match: boolean }[] = [];
    let index = 0;
    while (index < text.length) {
      const found = lower.indexOf(query, index);
      if (found === -1) {
        parts.push({ text: text.slice(index), match: false });
        break;
      }
      if (found > index) parts.push({ text: text.slice(index, found), match: false });
      parts.push({ text: text.slice(found, found + query.length), match: true });
      index = found + query.length;
    }
    return parts;
  }

  function onDragStart(event: DragEvent, row: Row): void {
    if (readOnly) return;
    dragging = row;
    event.dataTransfer?.setData('text/plain', row.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  function onDragOver(event: DragEvent, row: Row): void {
    if (readOnly || row.kind !== 'folder' || !dragging) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    dropTarget = row.id;
    if (expandTimer) clearTimeout(expandTimer);
    if (!expanded.includes(row.id)) {
      expandTimer = setTimeout(() => {
        if (!expanded.includes(row.id)) onexpand([...expanded, row.id]);
        expandTimer = null;
      }, 600);
    }
  }

  async function onDrop(event: DragEvent, row: Row): Promise<void> {
    event.preventDefault();
    const source = dragging;
    clearDrag();
    if (!source || row.kind !== 'folder') return;
    if (source.kind === 'folder') {
      if (source.id === row.id) {
        oninvalid?.('A folder cannot be moved inside itself.');
        return;
      }
      if (folderSubtreeIds(source.id).includes(row.id)) {
        oninvalid?.('A folder cannot be moved inside one of its own subfolders.');
        return;
      }
    }
    if (source.id === row.id) return;
    await onmove(source.kind, source.id, row.id);
  }

  function clearDrag(): void {
    dragging = null;
    dropTarget = null;
    if (expandTimer) {
      clearTimeout(expandTimer);
      expandTimer = null;
    }
  }

  function openContext(event: MouseEvent, row: Row): void {
    if (readOnly || menuItems(row).length === 0) return;
    event.preventDefault();
    contextMenu = { row, x: event.clientX, y: event.clientY };
  }

  function closeContext(): void {
    contextMenu = null;
  }

  function contextAction(item: MenuItem): void {
    closeContext();
    item.onSelect?.(new Event('select'));
  }
</script>

<svelte:window
  onclick={closeContext}
  onkeydown={(event) => {
    if (event.key === 'Escape') closeContext();
  }}
/>

<ul
  role="tree"
  aria-label="Notes"
  class="list-none space-y-px p-0"
  bind:this={treeElement}
  ondragleave={(event) => {
    if (!(event.currentTarget as Node).contains(event.relatedTarget as Node)) clearDrag();
  }}
>
  {#each rows as row (row.key)}
    {@const rowMenu = menuItems(row)}
    <li
      role="treeitem"
      aria-level={row.level}
      aria-expanded={row.kind === 'folder' ? row.expanded : undefined}
      aria-selected={row.kind === 'note' ? selectedNoteId === row.id : undefined}
      tabindex={activeId === row.id ? 0 : -1}
      data-tree-id={row.id}
      draggable={!readOnly && renamingId !== row.id}
      class={cx(
        'group relative flex h-7 items-center gap-1 rounded-md pr-1 text-sm outline-offset-0 focus-visible:outline-2 focus-visible:outline-focus-ring coarse:h-11',
        row.kind === 'folder' ? 'font-medium' : '',
        selectedNoteId === row.id
          ? 'bg-surface-active before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-accent'
          : 'hover:bg-surface-hover',
        dropTarget === row.id && 'ring-1 ring-inset ring-accent bg-accent-soft',
        row.level > 1 && 'border-l border-line',
        dragging?.id === row.id && 'opacity-50',
      )}
      style={`padding-left:${(row.level - 1) * 12 + 4}px`}
      onclick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest('button, input, [role="menu"]')) return;
        focusedId = row.id;
        activate(row);
      }}
      onkeydown={(event) => onRowKeydown(event, row)}
      onfocus={() => (focusedId = row.id)}
      oncontextmenu={(event) => openContext(event, row)}
      ondragstart={(event) => onDragStart(event, row)}
      ondragend={clearDrag}
      ondragover={(event) => onDragOver(event, row)}
      ondrop={(event) => void onDrop(event, row)}
    >
      {#if row.kind === 'folder'}
        <button
          type="button"
          tabindex="-1"
          aria-label={`${row.expanded ? 'Collapse' : 'Expand'} ${row.name}`}
          aria-expanded={row.expanded}
          class="grid size-5 shrink-0 place-items-center rounded text-text-muted hover:bg-surface-hover"
          onclick={(event) => {
            event.stopPropagation();
            toggle(row.id);
          }}
          onkeydown={(event) => event.stopPropagation()}
        >
          {#if row.hasChildren}
            <ChevronRight
              size={14}
              aria-hidden="true"
              class={cx('transition-transform', row.expanded && 'rotate-90')}
            />
          {:else}
            <span class="size-3.5" aria-hidden="true"></span>
          {/if}
        </button>
        {#if row.expanded}
          <FolderOpen size={15} aria-hidden="true" class="shrink-0 text-text-muted" />
        {:else}
          <Folder size={15} aria-hidden="true" class="shrink-0 text-text-muted" />
        {/if}
      {:else}
        <span class="size-5 shrink-0" aria-hidden="true"></span>
        <FileText size={15} aria-hidden="true" class="shrink-0 text-text-muted" />
      {/if}

      {#if renamingId === row.id}
        <input
          data-rename-input
          class="h-5 min-w-0 flex-1 rounded-sm border border-accent bg-surface px-1 text-sm text-text focus:outline-none"
          bind:value={renameValue}
          disabled={renameBusy}
          aria-label={`Rename ${row.name}`}
          onclick={(event) => event.stopPropagation()}
          onkeydown={(event) => {
            event.stopPropagation();
            if (event.key === 'Enter') void saveRename(row);
            if (event.key === 'Escape') cancelRename();
          }}
          onblur={cancelRename}
        />
      {:else}
        <span class="min-w-0 flex-1 truncate">
          {#each highlightParts(row.name) as part, index (index)}
            {#if part.match}
              <mark class="rounded bg-accent-soft px-0.5 text-accent-fg">{part.text}</mark>
            {:else}{part.text}{/if}
          {/each}
        </span>
      {/if}

      {#if row.kind === 'note' && row.note?.visibility === 'private'}
        <Lock size={12} aria-hidden="true" class="shrink-0 text-text-subtle" />
      {/if}
      {#if row.kind === 'folder' && row.count > 0}
        <span class="shrink-0 text-xs tabular-nums text-text-subtle">{row.count}</span>
      {/if}

      {#if !readOnly && renamingId !== row.id}
        <div
          class={cx(
            'absolute right-1 top-1/2 -translate-y-1/2 items-center gap-0.5 rounded-md bg-surface px-0.5',
            openMenuId === row.id ? 'flex' : 'hidden group-hover:flex group-focus-within:flex',
          )}
        >
          {#if row.kind === 'folder'}
            <button
              type="button"
              tabindex="-1"
              aria-label={`New note in ${row.name}`}
              class="grid size-5 place-items-center rounded text-text-muted hover:bg-surface-hover hover:text-text"
              onclick={(event) => {
                event.stopPropagation();
                onnewnote(row.id);
              }}
            >
              <Plus size={13} aria-hidden="true" />
            </button>
          {/if}
          {#if rowMenu.length > 0}
            <DropdownMenu
              label="Row actions"
              triggerLabel={`Actions for ${row.name}`}
              items={rowMenu}
              class="w-48"
              unstyledTrigger
              onOpenChange={(isOpen) => {
                if (isOpen) openMenuId = row.id;
                else if (openMenuId === row.id) openMenuId = null;
              }}
              triggerClass="inline-grid size-5 place-items-center rounded text-text-muted hover:bg-surface-hover hover:text-text"
            >
              {#snippet trigger()}
                <MoreHorizontal size={14} aria-hidden="true" />
              {/snippet}
            </DropdownMenu>
          {/if}
        </div>
      {/if}
    </li>
  {/each}
</ul>

{#if contextMenu}
  <div
    role="menu"
    tabindex="-1"
    aria-label={`Actions for ${contextMenu.row.name}`}
    class="fixed z-50 min-w-44 rounded-lg border border-line bg-surface-raised p-1 shadow-md"
    style={`left:${contextMenu.x}px;top:${contextMenu.y}px`}
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => {
      if (event.key === 'Escape') closeContext();
    }}
  >
    {#each menuItems(contextMenu.row) as item (item.label)}
      <button
        type="button"
        role="menuitem"
        class="flex h-8 w-full items-center rounded-md px-2.5 text-left text-sm text-text hover:bg-surface-hover"
        onclick={() => contextAction(item)}
      >
        {item.label}
      </button>
    {/each}
  </div>
{/if}
