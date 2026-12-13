<!--
  NotesWorkspace: shared project/personal notes screen (NOTE-01, NOTE-05, NOTE-06).
  The folder tree is the accessible ARIA tree from `lib/components/ui`;
  the list searches the whole scope, and every drag-style action has a
  "Move to…" menu equivalent.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import FolderTree from '$lib/components/ui/FolderTree.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import { noteErrorMessage } from '$lib/features/notes/errors';
  import { formatUpdated } from '$lib/features/notes/format';
  import FolderNameDialog from '$lib/features/notes/FolderNameDialog.svelte';
  import MoveToDialog, { type MoveDestination } from '$lib/features/notes/MoveToDialog.svelte';
  import { notesApi } from '$lib/features/notes/api';
  import type { FolderDto, NoteListItemDto } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { FileText, FolderPlus, Lock, Plus } from 'lucide-svelte';

  export interface NotesWorkspaceProps {
    scope: 'project' | 'personal';
    projectId?: string;
    readOnly?: boolean;
  }

  let { scope, projectId, readOnly = false }: NotesWorkspaceProps = $props();

  let folders = $state<FolderDto[]>([]);
  let notes = $state<NoteListItemDto[]>([]);
  let nextCursor = $state<string | null>(null);
  let loading = $state(true);
  let listLoading = $state(false);
  let loadError = $state('');
  let searchTerm = $state('');
  let message = $state('');
  let messageTone = $state<'info' | 'success' | 'error'>('info');

  let folderDialogOpen = $state(false);
  let folderDialogMode = $state<'create' | 'rename'>('create');
  let folderDialogTarget = $state<{ parentId: string | null; folder?: FolderDto }>({
    parentId: null,
  });
  let folderError = $state('');
  let folderBusy = $state(false);

  let moveOpen = $state(false);
  let moveTarget = $state<
    { type: 'folder'; folder: FolderDto } | { type: 'note'; note: NoteListItemDto } | null
  >(null);
  let moveError = $state('');
  let moveBusy = $state(false);

  let deleteFolderOpen = $state(false);
  let deleteFolderTarget = $state<FolderDto | null>(null);
  let deleteFolderError = $state('');
  let deleteFolderBusy = $state(false);

  let deleteNoteOpen = $state(false);
  let deleteNoteTarget = $state<NoteListItemDto | null>(null);
  let deleteNoteError = $state('');
  let deleteNoteBusy = $state(false);

  let requestSeq = 0;
  let folderKey = '';

  const selectedFolderId = $derived(page.url.searchParams.get('folder'));
  const treeSelectedId = $derived(
    selectedFolderId && folders.some((folder) => folder.id === selectedFolderId)
      ? selectedFolderId
      : null,
  );
  const selectedFolder = $derived(folders.find((folder) => folder.id === selectedFolderId) ?? null);
  const scopeLabel = $derived(scope === 'project' ? 'Notes' : 'My notes');

  const moveOptions = $derived.by(() => {
    const target = moveTarget;
    if (!target) return [];
    if (target.type === 'folder') {
      return buildDestinations(folderSubtree(target.folder.id), 'Top level (no folder)');
    }
    return buildDestinations(null, 'No folder');
  });

  const moveCurrentId = $derived(
    moveTarget?.type === 'folder'
      ? moveTarget.folder.parentId
      : moveTarget?.type === 'note'
        ? moveTarget.note.folderId
        : null,
  );

  $effect(() => {
    const key = `${scope}:${projectId ?? ''}`;
    if (key !== folderKey) {
      folderKey = key;
      void refreshFolders();
    }
  });

  $effect(() => {
    const term = searchTerm.trim();
    const folder = selectedFolderId;
    const delay = term ? 250 : 0;
    const timer = setTimeout(() => void refreshNotes(term, folder), delay);
    return () => clearTimeout(timer);
  });

  async function refreshFolders(): Promise<void> {
    try {
      folders = await notesApi.folders(projectId);
    } catch (error) {
      loadError = noteErrorMessage(error, 'Could not load folders.');
    }
  }

  async function refreshNotes(term = searchTerm.trim(), folder = selectedFolderId): Promise<void> {
    const request = ++requestSeq;
    listLoading = true;
    loadError = '';
    try {
      const result = await notesApi.list({
        scope,
        projectId,
        folderId: term ? null : folder,
        q: term || undefined,
      });
      if (request !== requestSeq) return;
      notes = result.items;
      nextCursor = result.nextCursor;
    } catch (error) {
      if (request !== requestSeq) return;
      loadError = noteErrorMessage(error, 'Could not load notes.');
    } finally {
      if (request === requestSeq) {
        listLoading = false;
        loading = false;
      }
    }
  }

  async function loadMore(): Promise<void> {
    if (!nextCursor || listLoading) return;
    const request = requestSeq;
    listLoading = true;
    try {
      const result = await notesApi.list({
        scope,
        projectId,
        folderId: searchTerm.trim() ? null : selectedFolderId,
        q: searchTerm.trim() || undefined,
        cursor: nextCursor,
      });
      if (request !== requestSeq) return;
      notes = [...notes, ...result.items];
      nextCursor = result.nextCursor;
    } catch (error) {
      loadError = noteErrorMessage(error, 'Could not load more notes.');
    } finally {
      listLoading = false;
    }
  }

  function listHref(folderId: string | null): string {
    const path =
      scope === 'project'
        ? resolve('/(app)/projects/[id]/notes', { id: projectId ?? '' })
        : resolve('/(app)/me/notes');
    return folderId ? `${path}?folder=${encodeURIComponent(folderId)}` : path;
  }

  function noteHref(noteId: string): string {
    const path =
      scope === 'project'
        ? resolve('/(app)/projects/[id]/notes/[noteId]', { id: projectId ?? '', noteId })
        : resolve('/(app)/me/notes/[noteId]', { noteId });
    return selectedFolderId ? `${path}?folder=${encodeURIComponent(selectedFolderId)}` : path;
  }

  function selectFolder(folderId: string | null): void {
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- listHref calls resolve()
    void goto(listHref(folderId));
  }

  async function createNote(): Promise<void> {
    if (readOnly) return;
    try {
      const folderId =
        selectedFolderId && folders.some((folder) => folder.id === selectedFolderId)
          ? selectedFolderId
          : null;
      const created = await notesApi.create({
        projectId: scope === 'project' ? projectId : undefined,
        folderId,
        title: 'Untitled note',
        bodyMd: '',
        visibility: scope === 'project' ? 'public' : 'private',
      });
      message = 'Note created.';
      messageTone = 'success';
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- noteHref calls resolve()
      await goto(noteHref(created.id));
    } catch (error) {
      message = noteErrorMessage(error, 'Could not create this note.');
      messageTone = 'error';
    }
  }

  function openCreateFolder(parentId: string | null): void {
    folderDialogMode = 'create';
    folderDialogTarget = { parentId };
    folderError = '';
    folderDialogOpen = true;
  }

  function openRenameFolder(folder: FolderDto): void {
    folderDialogMode = 'rename';
    folderDialogTarget = { parentId: folder.parentId, folder };
    folderError = '';
    folderDialogOpen = true;
  }

  async function submitFolder(name: string): Promise<void> {
    if (readOnly || folderBusy) return;
    folderBusy = true;
    folderError = '';
    try {
      if (folderDialogMode === 'create') {
        await notesApi.createFolder({
          kind: 'note',
          projectId: scope === 'project' ? projectId : undefined,
          parentId: folderDialogTarget.parentId,
          name,
        });
        message = `Folder “${name}” created.`;
      } else {
        const folder = folderDialogTarget.folder;
        if (!folder) return;
        await notesApi.updateFolder(folder.id, { name });
        message = `Folder renamed to “${name}”.`;
      }
      messageTone = 'success';
      folderDialogOpen = false;
      await refreshFolders();
    } catch (error) {
      folderError = noteErrorMessage(error, 'Could not save this folder.');
    } finally {
      folderBusy = false;
    }
  }

  function openMoveFolder(folder: FolderDto): void {
    moveTarget = { type: 'folder', folder };
    moveError = '';
    moveOpen = true;
  }

  function openMoveNote(note: NoteListItemDto): void {
    moveTarget = { type: 'note', note };
    moveError = '';
    moveOpen = true;
  }

  async function confirmMove(destinationId: string | null): Promise<void> {
    const target = moveTarget;
    if (!target || moveBusy) return;
    moveBusy = true;
    moveError = '';
    try {
      if (target.type === 'folder') {
        await notesApi.updateFolder(target.folder.id, { parentId: destinationId });
        message = `Folder “${target.folder.name}” moved.`;
        await refreshFolders();
      } else {
        await notesApi.update(target.note.id, {
          version: target.note.version,
          folderId: destinationId,
        });
        message = `Note “${target.note.title}” moved.`;
        await refreshNotes();
      }
      messageTone = 'success';
      moveOpen = false;
      moveTarget = null;
    } catch (error) {
      moveError = noteErrorMessage(error, 'Could not move this item.');
    } finally {
      moveBusy = false;
    }
  }

  function openDeleteFolder(folder: FolderDto): void {
    deleteFolderTarget = folder;
    deleteFolderError = '';
    deleteFolderOpen = true;
  }

  async function confirmDeleteFolder(): Promise<void> {
    const target = deleteFolderTarget;
    if (!target || deleteFolderBusy) return;
    deleteFolderBusy = true;
    deleteFolderError = '';
    try {
      await notesApi.deleteFolder(target.id);
      folders = folders.filter((folder) => folder.id !== target.id);
      deleteFolderOpen = false;
      deleteFolderTarget = null;
      message = `Folder “${target.name}” deleted.`;
      messageTone = 'success';
      if (selectedFolderId === target.id) {
        // eslint-disable-next-line svelte/no-navigation-without-resolve -- listHref calls resolve()
        await goto(listHref(null));
      } else await refreshNotes();
    } catch (error) {
      deleteFolderError = noteErrorMessage(error, 'Could not delete this folder.');
    } finally {
      deleteFolderBusy = false;
    }
  }

  function openDeleteNote(note: NoteListItemDto): void {
    deleteNoteTarget = note;
    deleteNoteError = '';
    deleteNoteOpen = true;
  }

  async function confirmDeleteNote(): Promise<void> {
    const target = deleteNoteTarget;
    if (!target || deleteNoteBusy) return;
    deleteNoteBusy = true;
    deleteNoteError = '';
    try {
      await notesApi.remove(target.id);
      notes = notes.filter((note) => note.id !== target.id);
      deleteNoteOpen = false;
      deleteNoteTarget = null;
      message = `Note “${target.title}” deleted.`;
      messageTone = 'success';
    } catch (error) {
      deleteNoteError = noteErrorMessage(error, 'Could not delete this note.');
    } finally {
      deleteNoteBusy = false;
    }
  }

  function sortedChildren(parentId: string | null): FolderDto[] {
    return folders
      .filter((folder) => folder.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function buildDestinations(exclude: string[] | null, rootLabel: string): MoveDestination[] {
    const output: MoveDestination[] = [{ id: null, label: rootLabel, depth: 0 }];
    function walk(parentId: string | null, depth: number): void {
      for (const folder of sortedChildren(parentId)) {
        if (exclude?.includes(folder.id)) continue;
        output.push({ id: folder.id, label: folder.name, depth });
        walk(folder.id, depth + 1);
      }
    }
    walk(null, 1);
    return output;
  }

  function folderSubtree(rootId: string): string[] {
    const ids = [rootId];
    let added = true;
    while (added) {
      added = false;
      for (const folder of folders) {
        if (folder.parentId && ids.includes(folder.parentId) && !ids.includes(folder.id)) {
          ids.push(folder.id);
          added = true;
        }
      }
    }
    return ids;
  }

  function noteMenu(note: NoteListItemDto) {
    return [
      { label: 'Move to…', onSelect: () => openMoveNote(note) },
      { label: 'Delete', onSelect: () => openDeleteNote(note) },
    ];
  }
</script>

<svelte:head>
  <title>{scopeLabel} · collab</title>
</svelte:head>

<section class="space-y-4">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h2 class="text-lg font-semibold">{scopeLabel}</h2>
      <p class="text-sm text-text-muted">
        {scope === 'project'
          ? 'Markdown notes for this project, organized in folders.'
          : 'Your private Markdown notes. Only you can see them.'}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <Button variant="secondary" onclick={() => openCreateFolder(null)} disabled={readOnly}>
        <FolderPlus size={16} aria-hidden="true" />
        New folder
      </Button>
      <Button onclick={() => void createNote()} disabled={readOnly}>
        <Plus size={16} aria-hidden="true" />
        New note
      </Button>
    </div>
  </div>

  {#if readOnly}
    <p role="status" class="rounded-md border border-warning bg-surface-raised px-3 py-2 text-sm">
      This project is archived. Notes are read-only until an admin unarchives it.
    </p>
  {/if}

  {#if loading}
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading notes"
      class="grid grid-cols-1 gap-4 md:grid-cols-[16rem_minmax(0,1fr)]"
    >
      <div class="space-y-2">
        <Skeleton class="h-8 w-full" />
        <Skeleton class="h-8 w-4/5" />
        <Skeleton class="h-8 w-3/5" />
      </div>
      <div class="space-y-2">
        <Skeleton class="h-10 w-full" />
        <Skeleton class="h-16 w-full" />
        <Skeleton class="h-16 w-full" />
      </div>
    </div>
  {:else}
    <div class="grid grid-cols-1 gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
      <aside class="rounded-lg border border-border bg-surface p-2" aria-label="Folders">
        <div class="mb-2 px-1 text-xs font-medium uppercase tracking-wide text-text-muted">
          Folders
        </div>
        <FolderTree
          {folders}
          selectedId={treeSelectedId}
          {readOnly}
          onselect={selectFolder}
          oncreate={openCreateFolder}
          onrename={openRenameFolder}
          onmove={openMoveFolder}
          ondelete={openDeleteFolder}
        />
      </aside>

      <div class="min-w-0 space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          <div class="min-w-56 flex-1">
            <Input
              label="Search notes"
              type="search"
              placeholder="Search every folder…"
              bind:value={searchTerm}
            />
          </div>
          {#if listLoading}
            <span role="status" class="text-xs text-text-muted">Updating…</span>
          {/if}
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 text-sm text-text-muted">
          <p aria-live="polite">
            {#if searchTerm.trim()}
              Searching all folders for “{searchTerm.trim()}”
            {:else if selectedFolder}
              {selectedFolder.name}
            {:else}
              All notes in this scope
            {/if}
          </p>
          <p>{notes.length}{nextCursor ? '+' : ''} {notes.length === 1 ? 'note' : 'notes'}</p>
        </div>

        {#if loadError}
          <div role="alert" class="space-y-2 rounded-md border border-danger p-3">
            <p class="text-sm">{loadError}</p>
            <Button
              variant="secondary"
              onclick={() => {
                void refreshFolders();
                void refreshNotes();
              }}
            >
              Try again
            </Button>
          </div>
        {:else if !listLoading && notes.length === 0}
          <EmptyState
            title={searchTerm.trim()
              ? 'No notes found'
              : selectedFolder
                ? 'This folder is empty'
                : 'No notes yet'}
            description={searchTerm.trim()
              ? 'Try a different search. Search covers every folder in this scope.'
              : 'Create a note to start writing in Markdown.'}
          >
            {#snippet icon()}<FileText size={28} aria-hidden="true" />{/snippet}
            {#snippet action()}
              {#if !readOnly}
                <Button onclick={() => void createNote()}>New note</Button>
              {/if}
            {/snippet}
          </EmptyState>
        {:else}
          <ul
            class="list-none divide-y divide-border rounded-lg border border-border bg-surface p-0"
          >
            {#each notes as note (note.id)}
              <li class="flex items-start gap-3 p-3">
                <div class="min-w-0 flex-1">
                  <a
                    href={noteHref(note.id)}
                    class="block truncate font-medium text-text hover:text-accent"
                  >
                    {note.title}
                  </a>
                  <div class="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                    <span>Updated {formatUpdated(note.updatedAt)}</span>
                    {#if note.visibility === 'private'}
                      <span
                        class="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5"
                      >
                        <Lock size={12} aria-hidden="true" />
                        Private
                      </span>
                    {:else}
                      <span class="rounded-full border border-border px-2 py-0.5">Public</span>
                    {/if}
                  </div>
                </div>
                {#if !readOnly}
                  <DropdownMenu
                    label="Note actions"
                    triggerLabel={`Note actions for ${note.title}`}
                    items={noteMenu(note)}
                  />
                {/if}
              </li>
            {/each}
          </ul>
          {#if nextCursor}
            <Button variant="secondary" loading={listLoading} onclick={() => void loadMore()}>
              Load more
            </Button>
          {/if}
        {/if}
      </div>
    </div>
  {/if}
</section>

<FolderNameDialog
  bind:open={folderDialogOpen}
  mode={folderDialogMode}
  initialName={folderDialogTarget.folder?.name ?? ''}
  parentName={folderDialogMode === 'create'
    ? (folders.find((folder) => folder.id === folderDialogTarget.parentId)?.name ?? null)
    : null}
  busy={folderBusy}
  error={folderError}
  onsubmit={(name) => void submitFolder(name)}
/>

<MoveToDialog
  bind:open={moveOpen}
  title={moveTarget?.type === 'folder' ? `Move “${moveTarget.folder.name}”` : 'Move note'}
  description="Choose a destination. This is the keyboard alternative to dragging."
  options={moveOptions}
  currentId={moveCurrentId}
  busy={moveBusy}
  error={moveError}
  onconfirm={(destination) => void confirmMove(destination)}
/>

<Dialog
  bind:open={deleteFolderOpen}
  title="Delete folder"
  description="Only empty folders can be deleted. Move or delete its notes and subfolders first."
>
  <div class="space-y-4">
    <p class="text-sm">
      Delete “{deleteFolderTarget?.name ?? ''}”? This cannot be undone.
    </p>
    {#if deleteFolderError}
      <p role="alert" class="text-sm text-danger">{deleteFolderError}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (deleteFolderOpen = false)}>Cancel</Button>
      <Button
        variant="danger"
        loading={deleteFolderBusy}
        onclick={() => void confirmDeleteFolder()}
      >
        Delete folder
      </Button>
    </div>
  </div>
</Dialog>

<Dialog
  bind:open={deleteNoteOpen}
  title="Delete note"
  description="This removes the note for everyone who can see it. It cannot be undone."
>
  <div class="space-y-4">
    <p class="text-sm">Delete “{deleteNoteTarget?.title ?? ''}”?</p>
    {#if deleteNoteError}
      <p role="alert" class="text-sm text-danger">{deleteNoteError}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (deleteNoteOpen = false)}>Cancel</Button>
      <Button variant="danger" loading={deleteNoteBusy} onclick={() => void confirmDeleteNote()}>
        Delete note
      </Button>
    </div>
  </div>
</Dialog>

<Toast {message} tone={messageTone} />
