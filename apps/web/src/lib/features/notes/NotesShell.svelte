<!--
  NotesShell: notes workspace shell. Desktop shows the resizable tree beside the
  editor; mobile shows the tree or the immersive editor. Owns data loading,
  dialog actions, quick switcher and persisted tree state.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import FolderNameDialog from './FolderNameDialog.svelte';
  import MoveToDialog, { type MoveDestination } from './MoveToDialog.svelte';
  import NoteBreadcrumb from './NoteBreadcrumb.svelte';
  import NotesQuickSwitcher from './NotesQuickSwitcher.svelte';
  import NotesSidebar from './NotesSidebar.svelte';
  import { noteErrorMessage } from './errors';
  import { notesApi } from './api';
  import { NOTE_SAVED_EVENT, type NoteSavedDetail } from './events';
  import type { FolderDto, NoteListItemDto } from '@collab/shared';
  import { shellChrome } from '$lib/features/shell/shell-chrome.svelte';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { session } from '$lib/stores/session.svelte';
  import { ChevronLeft, ChevronRight, FileText, PanelLeft, Search } from 'lucide-svelte';
  import type { Snippet } from 'svelte';

  export interface NotesShellProps {
    scope: 'project' | 'personal';
    projectId?: string;
    title?: string;
    readOnly?: boolean;
    children?: Snippet;
  }

  let { scope, projectId, title = 'Notes', readOnly = false, children }: NotesShellProps = $props();

  const MIN_WIDTH = 220;
  const MAX_WIDTH = 360;
  const scopeLabel = $derived(scope === 'project' ? 'Project' : 'My notes');
  const noteId = $derived(page.params.noteId ?? null);
  const viewerId = $derived(session.user?.id ?? '');

  let folders = $state<FolderDto[]>([]);
  let notes = $state<NoteListItemDto[]>([]);
  let loading = $state(true);
  let loadError = $state('');
  let filter = $state('');
  let segment = $state('mine');
  let sort = $state<'title' | 'updated'>('title');
  let expanded = $state<string[]>([]);
  let desktop = $state(false);
  let collapsed = $state(false);
  let sidebarWidth = $state(260);
  let quickOpen = $state(false);
  let message = $state('');
  let messageTone = $state<'info' | 'success' | 'error'>('info');

  let folderDialogOpen = $state(false);
  let folderParentId = $state<string | null>(null);
  let folderBusy = $state(false);
  let folderError = $state('');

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

  let loadedKey = '';
  let resizeStartX = 0;
  let resizeStartWidth = 260;

  const storageKey = $derived(`notes.${scope}.${projectId ?? 'personal'}`);
  const segments = $derived(
    scope === 'project'
      ? [
          { value: 'mine', label: 'Mine' },
          { value: 'shared', label: 'Shared' },
          { value: 'project', label: 'Project' },
        ]
      : [
          { value: 'mine', label: 'Mine' },
          { value: 'shared', label: 'Shared' },
        ],
  );

  const scopedNotes = $derived(
    notes.filter((note) => {
      if (segment === 'project') return true;
      if (segment === 'mine') return note.createdBy === viewerId;
      return note.createdBy !== viewerId;
    }),
  );
  const recent = $derived([...scopedNotes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5));
  const selectedNote = $derived(notes.find((note) => note.id === noteId) ?? null);
  const breadcrumbFolderId = $derived(selectedNote?.folderId ?? null);
  /** Mobile top bar shows the folder path; the note title is the page title. */
  const mobileTitle = $derived.by(() => {
    const current = selectedNote;
    if (!current) return title;
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const parts: string[] = [];
    let folder = current.folderId ? byId.get(current.folderId) : undefined;
    while (folder) {
      parts.unshift(folder.name);
      folder = folder.parentId ? byId.get(folder.parentId) : undefined;
    }
    return parts.length > 0 ? parts.join(' / ') : title;
  });

  const moveOptions = $derived.by(() => {
    const target = moveTarget;
    if (!target) return [];
    const exclude = target.type === 'folder' ? folderSubtree(target.folder.id) : null;
    return buildDestinations(exclude, target.type === 'folder' ? 'Top level' : 'No folder');
  });
  const moveCurrentId = $derived(
    moveTarget?.type === 'folder'
      ? moveTarget.folder.parentId
      : moveTarget?.type === 'note'
        ? moveTarget.note.folderId
        : null,
  );

  const treeProps = $derived({
    folders,
    notes: scopedNotes,
    selectedNoteId: noteId,
    filter,
    readOnly,
    sort,
    expanded,
    onexpand: (ids: string[]) => (expanded = ids),
    onopen: openNote,
    onnewnote: (folderId: string | null) => void createNote(folderId),
    onnewfolder: openCreateFolder,
    onmovefolder: openMoveFolder,
    ondeletefolder: openDeleteFolder,
    onmovenote: openMoveNote,
    ondeletenote: openDeleteNote,
    onpublish: (note: NoteListItemDto) => void publishNote(note),
    onrename: renameItem,
    onmove: moveItem,
    oninvalid: (text: string) => toast(text, 'error'),
  });

  $effect(() => {
    const key = `${scope}:${projectId ?? ''}`;
    if (loadedKey === key) return;
    loadedKey = key;
    segment = scope === 'project' ? 'project' : 'mine';
    expanded = readStored<string[]>(`${key}:expanded`, []);
    void loadAll();
  });

  $effect(() => {
    localStorage.setItem(`${storageKey}:expanded`, JSON.stringify(expanded));
  });

  let previousNoteId: string | null = null;
  $effect(() => {
    const current = noteId;
    if (current === previousNoteId) return;
    previousNoteId = current;
    if (loading) return;
    void refreshNotes();
  });

  $effect(() => {
    if (desktop && !noteId) {
      shellChrome.set({ title, backHref: null, immersive: false });
    } else if (!desktop && noteId) {
      shellChrome.set({
        title: mobileTitle,
        backHref: listHref(null),
        immersive: true,
      });
    } else {
      shellChrome.set({ title, backHref: null, immersive: false });
    }
    return () => shellChrome.reset();
  });

  $effect(() => {
    const media = window.matchMedia?.('(min-width: 1024px)');
    if (!media) return;
    desktop = media.matches;
    const onChange = (event: MediaQueryListEvent): void => {
      desktop = event.matches;
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  });

  $effect(() => {
    const onSaved = (event: Event): void => {
      const saved = (event as CustomEvent<NoteSavedDetail>).detail;
      if (!saved) return;
      const expectedProject = scope === 'project' ? (projectId ?? null) : null;
      if (saved.projectId !== expectedProject) return;
      notes = notes.map((item) =>
        item.id === saved.id
          ? {
              ...item,
              title: saved.title,
              updatedAt: saved.updatedAt,
              visibility: saved.visibility,
              folderId: saved.folderId,
              version: saved.version,
            }
          : item,
      );
    };
    window.addEventListener(NOTE_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(NOTE_SAVED_EVENT, onSaved);
  });

  $effect(() => {
    try {
      const stored = Number(localStorage.getItem('notes.sidebarWidth'));
      if (Number.isFinite(stored) && stored >= MIN_WIDTH && stored <= MAX_WIDTH) {
        sidebarWidth = stored;
      }
      collapsed = localStorage.getItem('notes.sidebarCollapsed') === '1';
    } catch {
      // Persistence is optional.
    }
  });

  function readStored<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  async function loadAll(): Promise<void> {
    loading = true;
    loadError = '';
    try {
      const [folderList, noteList] = await Promise.all([
        notesApi.folders(projectId),
        loadEveryNote(),
      ]);
      folders = folderList;
      notes = noteList;
    } catch (error) {
      loadError = noteErrorMessage(error, 'Could not load notes.');
    } finally {
      loading = false;
    }
  }

  async function loadEveryNote(): Promise<NoteListItemDto[]> {
    const all: NoteListItemDto[] = [];
    let cursor: string | undefined;
    for (let pageIndex = 0; pageIndex < 20; pageIndex += 1) {
      const result = await notesApi.list({ scope, projectId, cursor, limit: 100 });
      all.push(...result.items);
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    return all;
  }

  async function refreshFolders(): Promise<void> {
    folders = await notesApi.folders(projectId);
  }

  async function refreshNotes(): Promise<void> {
    notes = await loadEveryNote();
  }

  function listHref(folderId: string | null): string {
    const path =
      scope === 'project'
        ? resolve('/(app)/projects/[id]/notes', { id: projectId ?? '' })
        : resolve('/(app)/me/notes');
    return folderId ? `${path}?folder=${encodeURIComponent(folderId)}` : path;
  }

  function noteHref(id: string): string {
    return scope === 'project'
      ? resolve('/(app)/projects/[id]/notes/[noteId]', { id: projectId ?? '', noteId: id })
      : resolve('/(app)/me/notes/[noteId]', { noteId: id });
  }

  function openNote(note: NoteListItemDto): void {
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- noteHref calls resolve()
    void goto(noteHref(note.id));
  }

  function selectFolder(folderId: string | null): void {
    if (folderId) {
      const chain = folderChain(folderId);
      expanded = [...new Set([...expanded, ...chain])];
    }
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- listHref calls resolve()
    void goto(listHref(folderId));
  }

  function folderChain(folderId: string): string[] {
    const output: string[] = [];
    let current = folders.find((folder) => folder.id === folderId);
    while (current) {
      output.unshift(current.id);
      current = current.parentId
        ? folders.find((folder) => folder.id === current!.parentId)
        : undefined;
    }
    return output;
  }

  async function createNote(folderId: string | null): Promise<void> {
    if (readOnly) return;
    try {
      const created = await notesApi.create({
        projectId: scope === 'project' ? projectId : undefined,
        folderId,
        title: 'Untitled note',
        bodyMd: '',
        visibility: scope === 'project' ? 'public' : 'private',
      });
      if (folderId) expanded = [...new Set([...expanded, ...folderChain(folderId)])];
      await refreshNotes();
      toast('Note created.', 'success');
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- noteHref calls resolve()
      await goto(noteHref(created.id));
    } catch (error) {
      toast(noteErrorMessage(error, 'Could not create this note.'), 'error');
    }
  }

  function openCreateFolder(parentId: string | null): void {
    folderParentId = parentId;
    folderError = '';
    folderDialogOpen = true;
  }

  async function submitFolder(name: string): Promise<void> {
    if (readOnly || folderBusy) return;
    folderBusy = true;
    folderError = '';
    try {
      await notesApi.createFolder({
        kind: 'note',
        projectId: scope === 'project' ? projectId : undefined,
        parentId: folderParentId,
        name,
      });
      folderDialogOpen = false;
      if (folderParentId) expanded = [...new Set([...expanded, ...folderChain(folderParentId)])];
      await refreshFolders();
      toast(`Folder “${name}” created.`, 'success');
    } catch (error) {
      folderError = noteErrorMessage(error, 'Could not save this folder.');
    } finally {
      folderBusy = false;
    }
  }

  async function renameItem(kind: 'folder' | 'note', id: string, name: string): Promise<void> {
    try {
      if (kind === 'folder') {
        await notesApi.updateFolder(id, { name });
        await refreshFolders();
      } else {
        const note = notes.find((item) => item.id === id);
        if (!note) return;
        await notesApi.update(id, { version: note.version, title: name });
        await refreshNotes();
      }
      toast('Renamed.', 'success');
    } catch (error) {
      toast(noteErrorMessage(error, 'Could not rename this item.'), 'error');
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

  async function moveItem(
    kind: 'folder' | 'note',
    id: string,
    destination: string | null,
  ): Promise<void> {
    try {
      if (kind === 'folder') {
        await notesApi.updateFolder(id, { parentId: destination });
        await refreshFolders();
      } else {
        const note = notes.find((item) => item.id === id);
        if (!note) return;
        await notesApi.update(id, { version: note.version, folderId: destination });
        await refreshNotes();
      }
      if (destination) expanded = [...new Set([...expanded, ...folderChain(destination)])];
      toast('Moved.', 'success');
    } catch (error) {
      toast(noteErrorMessage(error, 'Could not move this item.'), 'error');
    }
  }

  async function confirmMove(destination: string | null): Promise<void> {
    const target = moveTarget;
    if (!target || moveBusy) return;
    moveBusy = true;
    moveError = '';
    try {
      if (target.type === 'folder') {
        await notesApi.updateFolder(target.folder.id, { parentId: destination });
        await refreshFolders();
        toast(`Folder “${target.folder.name}” moved.`, 'success');
      } else {
        await notesApi.update(target.note.id, {
          version: target.note.version,
          folderId: destination,
        });
        await refreshNotes();
        toast(`Note “${target.note.title}” moved.`, 'success');
      }
      if (destination) expanded = [...new Set([...expanded, ...folderChain(destination)])];
      moveOpen = false;
      moveTarget = null;
    } catch (error) {
      moveError = noteErrorMessage(error, 'Could not move this item.');
    } finally {
      moveBusy = false;
    }
  }

  async function publishNote(note: NoteListItemDto): Promise<void> {
    try {
      await notesApi.publish(note.id);
      await refreshNotes();
      toast('Note is now public.', 'success');
    } catch (error) {
      toast(noteErrorMessage(error, 'Could not publish this note.'), 'error');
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
      deleteFolderOpen = false;
      deleteFolderTarget = null;
      await refreshFolders();
      await refreshNotes();
      toast(`Folder “${target.name}” deleted.`, 'success');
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
      deleteNoteOpen = false;
      deleteNoteTarget = null;
      await refreshNotes();
      toast(`Note “${target.title}” deleted.`, 'success');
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

  function toast(text: string, tone: 'info' | 'success' | 'error'): void {
    message = text;
    messageTone = tone;
  }

  function toggleCollapsed(): void {
    collapsed = !collapsed;
    try {
      localStorage.setItem('notes.sidebarCollapsed', collapsed ? '1' : '0');
    } catch {
      // Persistence is optional.
    }
  }

  function startResize(event: PointerEvent): void {
    resizeStartX = event.clientX;
    resizeStartWidth = sidebarWidth;
    const move = (moveEvent: PointerEvent): void => {
      sidebarWidth = Math.min(
        MAX_WIDTH,
        Math.max(MIN_WIDTH, resizeStartWidth + moveEvent.clientX - resizeStartX),
      );
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      try {
        localStorage.setItem('notes.sidebarWidth', String(sidebarWidth));
      } catch {
        // Persistence is optional.
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      quickOpen = true;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === '\\') {
      event.preventDefault();
      if (desktop) toggleCollapsed();
    }
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

<div class="flex h-full min-h-0 bg-bg">
  {#if !noteId || desktop}
    {#if desktop && collapsed}
      <aside class="flex w-10 shrink-0 flex-col items-center border-r border-line bg-surface py-2">
        <IconButton label="Show notes sidebar" onclick={toggleCollapsed}>
          <PanelLeft size={17} aria-hidden="true" />
        </IconButton>
      </aside>
    {:else}
      <aside
        class="flex min-h-0 w-full shrink-0 flex-col lg:border-r lg:border-line"
        style={desktop ? `width:${sidebarWidth}px` : undefined}
      >
        <NotesSidebar
          {title}
          bind:filter
          {segment}
          {segments}
          {recent}
          tree={treeProps}
          {sort}
          {readOnly}
          onsegment={(value) => (segment = value)}
          onnewnote={() => void createNote(null)}
          onnewfolder={() => openCreateFolder(null)}
          oncollapseall={() => (expanded = [])}
          onsort={(value) => (sort = value)}
          onopen={openNote}
        />
      </aside>
      {#if desktop && !collapsed}
        <div
          role="slider"
          aria-orientation="vertical"
          aria-label="Resize notes sidebar"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          aria-valuenow={sidebarWidth}
          tabindex="0"
          class="hidden w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-accent/40 focus-visible:bg-accent/40 lg:block"
          onpointerdown={startResize}
          onkeydown={(event) => {
            if (event.key === 'ArrowLeft') sidebarWidth = Math.max(MIN_WIDTH, sidebarWidth - 16);
            if (event.key === 'ArrowRight') sidebarWidth = Math.min(MAX_WIDTH, sidebarWidth + 16);
          }}
        ></div>
      {/if}
    {/if}
  {/if}

  {#if desktop || noteId}
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <header
        class="hidden h-12 shrink-0 items-center gap-1 border-b border-line px-2 lg:flex lg:px-4"
      >
        {#if desktop && collapsed}
          <IconButton label="Show notes sidebar" onclick={toggleCollapsed}>
            <ChevronRight size={18} aria-hidden="true" />
          </IconButton>
        {:else if desktop}
          <IconButton label="Hide notes sidebar" onclick={toggleCollapsed}>
            <ChevronLeft size={18} aria-hidden="true" />
          </IconButton>
        {/if}
        <NoteBreadcrumb
          {scopeLabel}
          {folders}
          folderId={breadcrumbFolderId}
          onselect={selectFolder}
        />
        <div class="ml-auto flex shrink-0 items-center gap-1">
          {#if desktop && shellChrome.actions}
            {@render shellChrome.actions()}
          {/if}
          <IconButton label="Quick switcher" onclick={() => (quickOpen = true)}>
            <Search size={17} aria-hidden="true" />
          </IconButton>
        </div>
      </header>

      <div class="min-h-0 flex-1 overflow-y-auto">
        {#if noteId}
          {@render children?.()}
        {:else}
          <div class="grid h-full place-items-center p-6">
            <EmptyState
              title="Select a note or create one"
              description="Pick a note from the tree, or start something new."
            >
              {#snippet icon()}<FileText size={32} aria-hidden="true" />{/snippet}
              {#snippet action()}
                {#if !readOnly}
                  <Button onclick={() => void createNote(null)}>New note</Button>
                {/if}
              {/snippet}
            </EmptyState>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>

{#if loadError}
  <div role="alert" class="p-3 text-sm text-danger">{loadError}</div>
{/if}

<FolderNameDialog
  bind:open={folderDialogOpen}
  mode="create"
  initialName=""
  parentName={folderParentId
    ? (folders.find((folder) => folder.id === folderParentId)?.name ?? null)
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

<NotesQuickSwitcher
  bind:open={quickOpen}
  notes={scopedNotes}
  {folders}
  onopen={openNote}
  onclose={() => (quickOpen = false)}
/>

<Dialog
  bind:open={deleteFolderOpen}
  title="Delete folder"
  description="Only empty folders can be deleted. Move or delete its notes and subfolders first."
>
  <div class="space-y-4">
    <p class="text-sm">Delete “{deleteFolderTarget?.name ?? ''}”? This cannot be undone.</p>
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

{#if loading}
  <div role="status" aria-label="Loading notes" class="sr-only">Loading notes…</div>
{/if}

<Toast {message} tone={messageTone} />
