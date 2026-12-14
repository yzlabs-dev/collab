<!--
  FolderTree: ARIA tree for one note scope. `All notes` is a virtual root beside
  the real top-level folders. Keyboard: Up/Down move, Right expands or enters a
  folder, Left collapses or returns to the parent, Home/End jump, Enter/Space
  select. Every folder row also exposes a menu with New subfolder, Rename,
  Move to… and Delete, so no action requires a pointer.
  Usage: <FolderTree folders={folders} selectedId={folderId} onselect={select} />
-->
<script lang="ts">
  import DropdownMenu, { type MenuItem } from '$lib/components/ui/DropdownMenu.svelte';
  import { cx } from '$lib/utils/classes';
  import type { FolderDto } from '@collab/shared';
  import { ChevronRight, MoreHorizontal } from 'lucide-svelte';
  import { tick } from 'svelte';

  export interface FolderTreeProps {
    folders: FolderDto[];
    selectedId: string | null;
    label?: string;
    allLabel?: string;
    readOnly?: boolean;
    onselect: (folderId: string | null) => void;
    oncreate?: (parentId: string | null) => void;
    onrename?: (folder: FolderDto) => void;
    onmove?: (folder: FolderDto) => void;
    ondelete?: (folder: FolderDto) => void;
  }

  interface TreeRow {
    id: string;
    name: string;
    parentId: string | null;
    level: number;
    hasChildren: boolean;
    expanded: boolean;
  }

  let {
    folders,
    selectedId,
    label = 'Note folders',
    allLabel = 'All notes',
    readOnly = false,
    onselect,
    oncreate,
    onrename,
    onmove,
    ondelete,
  }: FolderTreeProps = $props();

  const ALL_ID = '__all_notes__';
  let expandedIds = $state<string[]>([]);
  let focusedId = $state<string | null>(null);
  let treeElement = $state<HTMLElement | null>(null);
  let folderSignature = '';

  const sortedFolders = $derived([...folders].sort((a, b) => a.name.localeCompare(b.name)));

  function childrenOf(parentId: string | null): FolderDto[] {
    return sortedFolders.filter((folder) => folder.parentId === parentId);
  }

  const rows = $derived.by(() => {
    const output: TreeRow[] = [
      {
        id: ALL_ID,
        name: allLabel,
        parentId: null,
        level: 1,
        hasChildren: false,
        expanded: false,
      },
    ];

    function walk(parentId: string | null, level: number): void {
      for (const folder of childrenOf(parentId)) {
        const hasChildren = childrenOf(folder.id).length > 0;
        const expanded = expandedIds.includes(folder.id);
        output.push({
          id: folder.id,
          name: folder.name,
          parentId,
          level,
          hasChildren,
          expanded,
        });
        if (hasChildren && expanded) walk(folder.id, level + 1);
      }
    }

    walk(null, 1);
    return output;
  });

  const activeId = $derived(
    rows.some((row) => row.id === (focusedId ?? selectedId ?? ALL_ID))
      ? (focusedId ?? selectedId ?? ALL_ID)
      : ALL_ID,
  );

  $effect(() => {
    const signature = folders.map((folder) => folder.id).join('|');
    if (signature !== folderSignature) {
      folderSignature = signature;
      // Start fully open so every folder is reachable without pointer input.
      expandedIds = folders.map((folder) => folder.id);
    }
  });

  $effect(() => {
    if (!selectedId) return;
    const chain: string[] = [];
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    let current = byId.get(selectedId);
    while (current?.parentId) {
      chain.push(current.parentId);
      current = byId.get(current.parentId);
    }
    const missing = chain.filter((id) => !expandedIds.includes(id));
    if (missing.length > 0) expandedIds = [...expandedIds, ...missing];
  });

  function toggle(id: string): void {
    expandedIds = expandedIds.includes(id)
      ? expandedIds.filter((value) => value !== id)
      : [...expandedIds, id];
  }

  async function focusRow(id: string): Promise<void> {
    focusedId = id;
    await tick();
    if (!treeElement) return;
    for (const element of treeElement.querySelectorAll<HTMLElement>('[data-tree-id]')) {
      if (element.dataset.treeId === id) {
        element.focus();
        return;
      }
    }
  }

  function selectRow(row: TreeRow): void {
    focusedId = row.id;
    onselect(row.id === ALL_ID ? null : row.id);
  }

  function onRowClick(event: MouseEvent, row: TreeRow): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, [role="menu"]')) return;
    selectRow(row);
  }

  function onRowKeydown(event: KeyboardEvent, row: TreeRow): void {
    if (event.target !== event.currentTarget) return;
    const index = rows.findIndex((item) => item.id === row.id);
    if (index === -1) return;

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        const next = rows[index + 1];
        if (next) void focusRow(next.id);
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        const previous = rows[index - 1];
        if (previous) void focusRow(previous.id);
        break;
      }
      case 'Home': {
        event.preventDefault();
        void focusRow(rows[0]!.id);
        break;
      }
      case 'End': {
        event.preventDefault();
        void focusRow(rows[rows.length - 1]!.id);
        break;
      }
      case 'ArrowRight': {
        event.preventDefault();
        if (!row.hasChildren) break;
        if (!row.expanded) {
          toggle(row.id);
        } else {
          const child = rows[index + 1];
          if (child && child.level > row.level) void focusRow(child.id);
        }
        break;
      }
      case 'ArrowLeft': {
        event.preventDefault();
        if (row.hasChildren && row.expanded) {
          toggle(row.id);
        } else if (row.parentId) {
          void focusRow(row.parentId);
        }
        break;
      }
      case 'Enter':
      case ' ': {
        event.preventDefault();
        selectRow(row);
        break;
      }
      default:
        break;
    }
  }

  function menuItems(folder: FolderDto): MenuItem[] {
    const items: MenuItem[] = [];
    if (oncreate) items.push({ label: 'New subfolder', onSelect: () => oncreate(folder.id) });
    if (onrename) items.push({ label: 'Rename', onSelect: () => onrename(folder) });
    if (onmove) items.push({ label: 'Move to…', onSelect: () => onmove(folder) });
    if (ondelete) items.push({ label: 'Delete', onSelect: () => ondelete(folder) });
    return items;
  }
</script>

<ul role="tree" aria-label={label} class="list-none space-y-0.5 p-0" bind:this={treeElement}>
  {#each rows as row (row.id)}
    {@const folder =
      row.id === ALL_ID ? null : (folders.find((item) => item.id === row.id) ?? null)}
    {#if row.id === ALL_ID}
      <li
        role="treeitem"
        aria-label={allLabel}
        aria-level={1}
        aria-selected={selectedId === null}
        tabindex={activeId === ALL_ID ? 0 : -1}
        data-tree-id={ALL_ID}
        class={cx(
          'flex min-h-9 items-center gap-1 rounded-md px-1 focus-visible:outline-2 focus-visible:outline-focus-ring',
          selectedId === null ? 'bg-surface-active before:bg-accent' : 'hover:bg-surface-hover',
        )}
        onclick={(event) => {
          const target = event.target as HTMLElement | null;
          if (target?.closest('button, a, input, [role="menu"]')) return;
          focusedId = ALL_ID;
          onselect(null);
        }}
        onkeydown={(event) => {
          if (event.target !== event.currentTarget) return;
          onRowKeydown(event, row);
        }}
        onfocus={() => {
          if (focusedId !== ALL_ID) focusedId = ALL_ID;
        }}
      >
        <span class="size-7 shrink-0" aria-hidden="true"></span>
        <span class="min-w-0 flex-1 truncate text-sm font-medium">{allLabel}</span>
      </li>
    {:else if folder}
      <li
        role="treeitem"
        aria-label={row.name}
        aria-level={row.level}
        aria-expanded={row.hasChildren ? row.expanded : undefined}
        aria-selected={selectedId === row.id}
        tabindex={activeId === row.id ? 0 : -1}
        data-tree-id={row.id}
        class={cx(
          'rounded-md outline-offset-0 focus-visible:outline-2 focus-visible:outline-focus-ring',
          selectedId === row.id ? 'bg-surface-active before:bg-accent' : 'hover:bg-surface-hover',
        )}
        onclick={(event) => onRowClick(event, row)}
        onkeydown={(event) => onRowKeydown(event, row)}
        onfocus={() => {
          if (focusedId !== row.id) focusedId = row.id;
        }}
      >
        <div
          class="flex min-h-9 items-center gap-1 pr-1"
          style={`padding-left: ${(row.level - 1) * 1.25}rem`}
        >
          {#if row.hasChildren}
            <button
              type="button"
              tabindex="-1"
              aria-label={`${row.expanded ? 'Collapse' : 'Expand'} ${row.name}`}
              aria-expanded={row.expanded}
              class="grid size-7 shrink-0 place-items-center rounded-sm text-text-muted hover:bg-surface-hover"
              onclick={(event) => {
                event.stopPropagation();
                toggle(row.id);
              }}
            >
              <ChevronRight
                size={16}
                aria-hidden="true"
                class={cx('transition-transform', row.expanded && 'rotate-90')}
              />
            </button>
          {:else}
            <span class="size-7 shrink-0" aria-hidden="true"></span>
          {/if}

          <span
            class="min-w-0 flex-1 truncate text-sm"
            class:text-text-muted={!row.hasChildren && row.id !== ALL_ID}
          >
            {row.name}
          </span>

          {#if !readOnly && menuItems(folder).length > 0}
            <div class="shrink-0">
              <DropdownMenu
                label="Folder actions"
                triggerLabel={`Actions for ${row.name}`}
                items={menuItems(folder)}
                class="z-50 min-w-44 rounded-lg border border-line bg-surface-raised p-1 shadow-md"
              >
                {#snippet trigger()}
                  <MoreHorizontal size={16} aria-hidden="true" />
                {/snippet}
              </DropdownMenu>
            </div>
          {/if}
        </div>
      </li>
    {/if}
  {/each}
</ul>
