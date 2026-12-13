<!--
  DocumentsWorkspace: shared project/personal documents screen (DOC-01…06).
  The folder tree is the same accessible ARIA tree as notes; the list searches
  the whole scope and every drag action has a menu alternative. Archived
  projects are read-only. Outsiders never reach this component: the project
  layout renders the generic not-found state when the API hides the project.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import FolderTree from '$lib/components/ui/FolderTree.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import SideChatsDialog from '$lib/features/chat/sidechats/SideChatsDialog.svelte';
  import DocumentList from '$lib/features/documents/DocumentList.svelte';
  import DocumentPreviewDialog from '$lib/features/documents/DocumentPreviewDialog.svelte';
  import UploadPanel from '$lib/features/documents/UploadPanel.svelte';
  import { documentsApi } from '$lib/features/documents/api';
  import { documentErrorMessage } from '$lib/features/documents/errors';
  import type { DocumentView } from '$lib/features/documents/DocumentItem.svelte';
  import FolderNameDialog from '$lib/features/notes/FolderNameDialog.svelte';
  import MoveToDialog, { type MoveDestination } from '$lib/features/notes/MoveToDialog.svelte';
  import { session } from '$lib/stores/session.svelte';
  import type { DocumentDto, FolderDto } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { FileText, FolderPlus, LayoutGrid, List, Lock } from 'lucide-svelte';

  export interface DocumentsWorkspaceProps {
    scope: 'project' | 'personal';
    projectId?: string;
    readOnly?: boolean;
  }

  let { scope, projectId, readOnly = false }: DocumentsWorkspaceProps = $props();

  let folders = $state<FolderDto[]>([]);
  let documents = $state<DocumentDto[]>([]);
  let users = $state<{ id: string; name: string }[]>([]);
  let nextCursor = $state<string | null>(null);
  let loading = $state(true);
  let listLoading = $state(false);
  let loadError = $state('');
  let searchTerm = $state('');
  let view = $state<DocumentView>('grid');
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
    { type: 'folder'; folder: FolderDto } | { type: 'document'; document: DocumentDto } | null
  >(null);
  let moveError = $state('');
  let moveBusy = $state(false);

  let deleteFolderOpen = $state(false);
  let deleteFolderTarget = $state<FolderDto | null>(null);
  let deleteFolderError = $state('');
  let deleteFolderBusy = $state(false);

  let deleteDocumentOpen = $state(false);
  let deleteDocumentTarget = $state<DocumentDto | null>(null);
  let deleteDocumentError = $state('');
  let deleteDocumentBusy = $state(false);

  let publishOpen = $state(false);
  let publishTarget = $state<DocumentDto | null>(null);
  let publishError = $state('');
  let publishBusy = $state(false);

  let previewOpen = $state(false);
  let previewTarget = $state<DocumentDto | null>(null);

  let chatOpen = $state(false);
  let chatTarget = $state<DocumentDto | null>(null);

  let requestSeq = 0;
  let loadedKey = '';
  let treeDragging = $state(false);

  const selectedFolderId = $derived(page.url.searchParams.get('folder'));
  const effectiveFolderId = $derived(
    selectedFolderId &&
      folders.length > 0 &&
      !folders.some((folder) => folder.id === selectedFolderId)
      ? null
      : selectedFolderId,
  );
  const treeSelectedId = $derived(
    effectiveFolderId && folders.some((folder) => folder.id === effectiveFolderId)
      ? effectiveFolderId
      : null,
  );
  const selectedFolder = $derived(
    folders.find((folder) => folder.id === effectiveFolderId) ?? null,
  );
  const scopeLabel = $derived(scope === 'project' ? 'Documents' : 'My documents');
  const currentUserId = $derived(session.user?.id ?? '');
  const uploaders = $derived(new Map(users.map((user) => [user.id, user.name])));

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
      : moveTarget?.type === 'document'
        ? moveTarget.document.folderId
        : null,
  );

  $effect(() => {
    const key = `${scope}:${projectId ?? ''}`;
    if (key !== loadedKey) {
      loadedKey = key;
      folders = [];
      documents = [];
      nextCursor = null;
      void refreshFolders();
      void refreshUsers();
    }
  });

  $effect(() => {
    const term = searchTerm.trim();
    const folder = effectiveFolderId;
    const timer = setTimeout(() => void refreshDocuments(term, folder), term ? 250 : 0);
    return () => clearTimeout(timer);
  });

  function canEdit(document: DocumentDto): boolean {
    if (readOnly) return false;
    if (document.createdBy === currentUserId) return true;
    // Admins may edit only public project documents; private ones stay author-only.
    return scope === 'project' && document.visibility === 'public' && session.isAdmin;
  }

  function canPublish(document: DocumentDto): boolean {
    return scope === 'project' && !readOnly && document.createdBy === currentUserId;
  }

  function folderHref(folderId: string | null): string {
    const path =
      scope === 'project'
        ? resolve('/(app)/projects/[id]/documents', { id: projectId ?? '' })
        : resolve('/(app)/me/documents');
    return folderId ? `${path}?folder=${encodeURIComponent(folderId)}` : path;
  }

  function selectFolder(folderId: string | null): void {
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- folderHref calls resolve()
    void goto(folderHref(folderId));
  }

  async function refreshFolders(): Promise<void> {
    try {
      folders = await documentsApi.folders(projectId);
    } catch (error) {
      loadError = documentErrorMessage(error, 'Could not load folders.');
    }
  }

  async function refreshUsers(): Promise<void> {
    try {
      users = await documentsApi.users();
    } catch {
      // Uploader names are cosmetic; the list still works without the directory.
    }
  }

  async function refreshDocuments(
    term = searchTerm.trim(),
    folder = effectiveFolderId,
  ): Promise<void> {
    const request = ++requestSeq;
    listLoading = true;
    loadError = '';
    try {
      const result = await documentsApi.list({
        scope,
        projectId,
        folderId: term ? null : folder,
        q: term || undefined,
      });
      if (request !== requestSeq) return;
      documents = result.items;
      nextCursor = result.nextCursor;
    } catch (error) {
      if (request !== requestSeq) return;
      loadError = documentErrorMessage(error, 'Could not load documents.');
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
      const result = await documentsApi.list({
        scope,
        projectId,
        folderId: searchTerm.trim() ? null : effectiveFolderId,
        q: searchTerm.trim() || undefined,
        cursor: nextCursor,
      });
      if (request !== requestSeq) return;
      documents = [...documents, ...result.items];
      nextCursor = result.nextCursor;
    } catch (error) {
      loadError = documentErrorMessage(error, 'Could not load more documents.');
    } finally {
      listLoading = false;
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
        await documentsApi.createFolder({
          kind: 'document',
          projectId: scope === 'project' ? projectId : undefined,
          parentId: folderDialogTarget.parentId,
          name,
        });
        message = `Folder “${name}” created.`;
      } else {
        const folder = folderDialogTarget.folder;
        if (!folder) return;
        await documentsApi.updateFolder(folder.id, { name });
        message = `Folder renamed to “${name}”.`;
      }
      messageTone = 'success';
      folderDialogOpen = false;
      await refreshFolders();
    } catch (error) {
      folderError = documentErrorMessage(error, 'Could not save this folder.');
    } finally {
      folderBusy = false;
    }
  }

  function openMoveFolder(folder: FolderDto): void {
    moveTarget = { type: 'folder', folder };
    moveError = '';
    moveOpen = true;
  }

  function openMoveDocument(document: DocumentDto): void {
    moveTarget = { type: 'document', document };
    moveError = '';
    moveOpen = true;
  }

  async function confirmMove(destinationId: string | null): Promise<void> {
    const target = moveTarget;
    if (!target || moveBusy || readOnly) return;
    moveBusy = true;
    moveError = '';
    try {
      if (target.type === 'folder') {
        await documentsApi.updateFolder(target.folder.id, { parentId: destinationId });
        message = `Folder “${target.folder.name}” moved.`;
        await refreshFolders();
      } else {
        await documentsApi.update(target.document.id, { folderId: destinationId });
        message = `Document “${target.document.name}” moved.`;
        await refreshDocuments();
      }
      messageTone = 'success';
      moveOpen = false;
      moveTarget = null;
    } catch (error) {
      moveError = documentErrorMessage(error, 'Could not move this item.');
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
    if (!target || deleteFolderBusy || readOnly) return;
    deleteFolderBusy = true;
    deleteFolderError = '';
    try {
      await documentsApi.deleteFolder(target.id);
      folders = folders.filter((folder) => folder.id !== target.id);
      deleteFolderOpen = false;
      deleteFolderTarget = null;
      message = `Folder “${target.name}” deleted.`;
      messageTone = 'success';
      if (effectiveFolderId === target.id) {
        selectFolder(null);
      } else {
        await refreshDocuments();
      }
    } catch (error) {
      deleteFolderError = documentErrorMessage(error, 'Could not delete this folder.');
    } finally {
      deleteFolderBusy = false;
    }
  }

  async function renameDocument(document: DocumentDto, name: string): Promise<string | null> {
    if (readOnly) return 'This project is archived, so it is read-only.';
    try {
      const updated = await documentsApi.update(document.id, { name });
      documents = documents.map((item) => (item.id === updated.id ? updated : item));
      message = `Document renamed to “${updated.name}”.`;
      messageTone = 'success';
      return null;
    } catch (error) {
      return documentErrorMessage(error, 'Could not rename this document.');
    }
  }

  function openDeleteDocument(document: DocumentDto): void {
    deleteDocumentTarget = document;
    deleteDocumentError = '';
    deleteDocumentOpen = true;
  }

  async function confirmDeleteDocument(): Promise<void> {
    const target = deleteDocumentTarget;
    if (!target || deleteDocumentBusy || readOnly) return;
    deleteDocumentBusy = true;
    deleteDocumentError = '';
    try {
      await documentsApi.remove(target.id);
      documents = documents.filter((document) => document.id !== target.id);
      deleteDocumentOpen = false;
      deleteDocumentTarget = null;
      message = `Document “${target.name}” deleted.`;
      messageTone = 'success';
    } catch (error) {
      deleteDocumentError = documentErrorMessage(error, 'Could not delete this document.');
    } finally {
      deleteDocumentBusy = false;
    }
  }

  function openPublish(document: DocumentDto): void {
    publishTarget = document;
    publishError = '';
    publishOpen = true;
  }

  async function confirmPublish(): Promise<void> {
    const target = publishTarget;
    if (!target || publishBusy || readOnly) return;
    publishBusy = true;
    publishError = '';
    try {
      const updated = await documentsApi.publish(target.id);
      documents = documents.map((item) => (item.id === updated.id ? updated : item));
      publishOpen = false;
      publishTarget = null;
      message = `“${updated.name}” is now public.`;
      messageTone = 'success';
    } catch (error) {
      publishError = documentErrorMessage(error, 'Could not publish this document.');
    } finally {
      publishBusy = false;
    }
  }

  function openPreview(document: DocumentDto): void {
    previewTarget = document;
    previewOpen = true;
  }

  function openChat(document: DocumentDto): void {
    chatTarget = document;
    chatOpen = true;
  }

  function download(item: DocumentDto): void {
    const link = document.createElement('a');
    link.href = documentsApi.downloadUrl(item.id);
    link.download = item.name;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function onUploaded(): void {
    void refreshDocuments();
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

  function onTreeDragOver(event: DragEvent): void {
    if (readOnly) return;
    if (!event.dataTransfer?.types.includes('application/x-collab-document')) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    treeDragging = true;
  }

  function onTreeDrop(event: DragEvent): void {
    treeDragging = false;
    if (readOnly) return;
    const id = event.dataTransfer?.getData('application/x-collab-document');
    if (!id) return;
    const row = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-tree-id]');
    if (!row) return;
    event.preventDefault();
    const folderId = row.dataset.treeId;
    const destinationId = folders.some((folder) => folder.id === folderId) ? folderId : null;
    const document = documents.find((item) => item.id === id);
    if (!document) return;
    if (document.folderId === destinationId) return;
    void (async () => {
      try {
        await documentsApi.update(document.id, { folderId: destinationId });
        message = `Document “${document.name}” moved.`;
        messageTone = 'success';
        await refreshDocuments();
      } catch (error) {
        message = documentErrorMessage(error, 'Could not move this document.');
        messageTone = 'error';
      }
    })();
  }
</script>

<svelte:head>
  <title>{scopeLabel} · collab</title>
</svelte:head>

<section class="space-y-4">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h2 class="text-lg font-semibold">{scopeLabel}</h2>
      <p class="flex items-center gap-1 text-sm text-text-muted">
        {#if scope === 'project'}
          Files for this project, organized in folders.
        {:else}
          <Lock size={14} aria-hidden="true" />
          Your private files. Only you can see them.
        {/if}
      </p>
    </div>
    {#if !readOnly}
      <Button variant="secondary" onclick={() => openCreateFolder(null)}>
        <FolderPlus size={16} aria-hidden="true" />
        New folder
      </Button>
    {/if}
  </div>

  {#if loading}
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading documents"
      class="grid grid-cols-1 gap-4 md:grid-cols-[16rem_minmax(0,1fr)]"
    >
      <div class="space-y-2">
        <Skeleton class="h-8 w-full" />
        <Skeleton class="h-8 w-4/5" />
        <Skeleton class="h-8 w-3/5" />
      </div>
      <div class="space-y-2">
        <Skeleton class="h-24 w-full" />
        <Skeleton class="h-16 w-full" />
        <Skeleton class="h-16 w-full" />
      </div>
    </div>
  {:else}
    <UploadPanel
      {scope}
      {projectId}
      folderId={effectiveFolderId ?? null}
      folderName={selectedFolder?.name ?? null}
      {readOnly}
      onuploaded={onUploaded}
    />

    <div class="grid grid-cols-1 gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
      <aside
        class="h-fit rounded-lg border bg-surface p-2"
        class:border-accent={treeDragging}
        class:border-border={!treeDragging}
        aria-label="Document folders"
        ondragover={onTreeDragOver}
        ondragleave={(event) => {
          const next = event.relatedTarget as Node | null;
          if (next && event.currentTarget.contains(next)) return;
          treeDragging = false;
        }}
        ondrop={onTreeDrop}
      >
        <div class="mb-2 px-1 text-xs font-medium tracking-wide text-text-muted uppercase">
          Folders
        </div>
        <FolderTree
          {folders}
          selectedId={treeSelectedId}
          label="Document folders"
          allLabel="All documents"
          {readOnly}
          onselect={selectFolder}
          oncreate={openCreateFolder}
          onrename={openRenameFolder}
          onmove={openMoveFolder}
          ondelete={openDeleteFolder}
        />
        {#if !readOnly}
          <p class="mt-2 px-1 text-xs text-text-muted">
            Drag a document onto a folder to move it, or use its “Move to…” menu.
          </p>
        {/if}
      </aside>

      <div class="min-w-0 space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          <div class="min-w-56 flex-1">
            <Input
              label="Search documents"
              type="search"
              placeholder="Search every folder…"
              bind:value={searchTerm}
            />
          </div>
          <div role="group" aria-label="Layout" class="flex gap-1">
            <Button
              variant={view === 'grid' ? 'primary' : 'secondary'}
              aria-pressed={view === 'grid'}
              onclick={() => (view = 'grid')}
            >
              <LayoutGrid size={16} aria-hidden="true" />
              Grid
            </Button>
            <Button
              variant={view === 'list' ? 'primary' : 'secondary'}
              aria-pressed={view === 'list'}
              onclick={() => (view = 'list')}
            >
              <List size={16} aria-hidden="true" />
              List
            </Button>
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
              All documents in this scope
            {/if}
          </p>
          <p>
            {documents.length}{nextCursor ? '+' : ''}
            {documents.length === 1 ? 'document' : 'documents'}
          </p>
        </div>

        {#if loadError}
          <div role="alert" class="space-y-2 rounded-md border border-danger p-3">
            <p class="text-sm">{loadError}</p>
            <Button
              variant="secondary"
              onclick={() => {
                void refreshFolders();
                void refreshDocuments();
              }}
            >
              Try again
            </Button>
          </div>
        {:else if !listLoading && documents.length === 0}
          <EmptyState
            title={searchTerm.trim()
              ? 'No documents found'
              : selectedFolder
                ? 'This folder is empty'
                : 'No documents yet'}
            description={searchTerm.trim()
              ? 'Try a different search. Search covers every folder in this scope.'
              : 'Upload files with the dropzone above or the Choose files button.'}
          >
            {#snippet icon()}<FileText size={28} aria-hidden="true" />{/snippet}
          </EmptyState>
        {:else}
          <DocumentList
            {documents}
            {view}
            {uploaders}
            {readOnly}
            {canEdit}
            {canPublish}
            onpreview={openPreview}
            ondownload={download}
            onrename={renameDocument}
            onmove={openMoveDocument}
            ondelete={openDeleteDocument}
            onpublish={openPublish}
            onchat={openChat}
          />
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
  title={moveTarget?.type === 'folder'
    ? `Move “${moveTarget.folder.name}”`
    : moveTarget?.type === 'document'
      ? `Move “${moveTarget.document.name}”`
      : 'Move'}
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
  description="Only empty folders can be deleted. Move or delete its documents and subfolders first."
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
  bind:open={deleteDocumentOpen}
  title="Delete document"
  description="This removes the document for everyone who can see it. It cannot be undone."
>
  <div class="space-y-4">
    <p class="text-sm">Delete “{deleteDocumentTarget?.name ?? ''}”?</p>
    {#if deleteDocumentError}
      <p role="alert" class="text-sm text-danger">{deleteDocumentError}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (deleteDocumentOpen = false)}>Cancel</Button>
      <Button
        variant="danger"
        loading={deleteDocumentBusy}
        onclick={() => void confirmDeleteDocument()}
      >
        Delete document
      </Button>
    </div>
  </div>
</Dialog>

<Dialog
  bind:open={publishOpen}
  title="Make public"
  description="Everyone in this project will be able to see this document."
>
  <div class="space-y-4">
    <p class="text-sm">
      Make “{publishTarget?.name ?? ''}” public? You cannot make it private again.
    </p>
    {#if publishError}
      <p role="alert" class="text-sm text-danger">{publishError}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (publishOpen = false)}>Cancel</Button>
      <Button loading={publishBusy} onclick={() => void confirmPublish()}>Make public</Button>
    </div>
  </div>
</Dialog>

<DocumentPreviewDialog
  bind:open={previewOpen}
  document={previewTarget}
  uploaderName={previewTarget ? (uploaders.get(previewTarget.createdBy) ?? 'Unknown member') : ''}
  ondownload={download}
/>

{#if chatTarget}
  <SideChatsDialog
    bind:open={chatOpen}
    parentType="document"
    parentId={chatTarget.id}
    parentTitle={chatTarget.name}
    {readOnly}
  />
{/if}

<Toast {message} tone={messageTone} />
