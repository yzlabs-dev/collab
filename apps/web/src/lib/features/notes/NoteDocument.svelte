<!--
  NoteDocument: one note for a project or personal scope. Loads the note, owns
  the versioned 1.5 s autosave (NOTE-03), the conflict banner and the publish
  confirmation. The page is a borderless writing column: big title, quiet meta
  line, body from the lazily loaded Tiptap editor (rich) or a Markdown
  textarea (source). Header actions live in the shell top bar on mobile and in
  the notes header on desktop.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import { ApiRequestError } from '$lib/api/json';
  import { noteErrorMessage } from '$lib/features/notes/errors';
  import { formatUpdated } from '$lib/features/notes/format';
  import { NoteAutosave } from '$lib/features/notes/autosave.svelte';
  import { notesApi } from '$lib/features/notes/api';
  import { dispatchNoteSaved } from '$lib/features/notes/events';
  import { unsavedDrafts } from '$lib/features/pwa/drafts.svelte';
  import { loadNoteEditor, type NoteEditorComponent } from '$lib/features/notes/editor/loader';
  import { shellChrome } from '$lib/features/shell/shell-chrome.svelte';
  import MarkdownView from '$lib/markdown/MarkdownView.svelte';
  import { session } from '$lib/stores/session.svelte';
  import type { NoteDto } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import {
    Code2,
    Copy,
    Download,
    FileText,
    Keyboard,
    Lock,
    MoreHorizontal,
    Trash2,
    Users,
  } from 'lucide-svelte';
  import { onDestroy, onMount } from 'svelte';

  export interface NoteDocumentProps {
    scope: 'project' | 'personal';
    noteId: string;
    projectId?: string;
    readOnly?: boolean;
    /** Test seam; the route otherwise lazy-loads the Tiptap editor. */
    editor?: NoteEditorComponent;
  }

  let {
    scope,
    noteId,
    projectId,
    readOnly = false,
    editor: injectedEditor,
  }: NoteDocumentProps = $props();

  let note = $state<NoteDto | null>(null);
  let loading = $state(true);
  let loadError = $state('');
  let notFound = $state(false);
  let titleDraft = $state('');
  let bodyMd = $state('');
  let reloadToken = $state(0);
  let savedAt = $state(0);
  let autosave = $state<NoteAutosave | null>(null);
  let EditorComponent = $state<NoteEditorComponent | null>(null);
  let editorError = $state('');
  let mode = $state<'rich' | 'source'>('rich');

  let reloadOpen = $state(false);
  let localCopy = $state('');
  let localTitle = $state('');
  let publishOpen = $state(false);
  let publishBusy = $state(false);
  let publishError = $state('');
  let deleteOpen = $state(false);
  let deleteBusy = $state(false);
  let deleteError = $state('');
  let shortcutsOpen = $state(false);
  let message = $state('');
  let messageTone = $state<'info' | 'success' | 'error'>('info');

  $effect(() => {
    if (injectedEditor) EditorComponent = injectedEditor;
  });

  $effect(() => {
    const key = `note:${scope}:${noteId}`;
    unsavedDrafts.set(key, autosave?.pending ?? false);
    return () => unsavedDrafts.clear(key);
  });

  const folderParam = $derived(page.url.searchParams.get('folder'));
  const backHref = $derived(
    (scope === 'project'
      ? resolve('/(app)/projects/[id]/notes', { id: projectId ?? '' })
      : resolve('/(app)/me/notes')) +
      (folderParam ? `?folder=${encodeURIComponent(folderParam)}` : ''),
  );
  const canPublish = $derived(
    scope === 'project' &&
      !readOnly &&
      note?.visibility === 'private' &&
      note.createdBy === session.user?.id,
  );
  const saveMessage = $derived(autosave?.message ?? '');
  const saveFailed = $derived(autosave?.status === 'failed');
  const visibilityLabel = $derived(note?.visibility === 'private' ? 'Private' : 'Public');

  const visibilityItems = $derived(
    canPublish
      ? [{ label: 'Make public…', icon: Users, onSelect: () => (publishOpen = true) }]
      : [],
  );

  const noteMenuItems = $derived([
    {
      label: mode === 'rich' ? 'View Markdown source' : 'View rich text',
      icon: Code2,
      onSelect: () => toggleMode(),
    },
    { label: 'Copy as Markdown', icon: Copy, onSelect: () => void copyMarkdown() },
    { label: 'Download .md', icon: Download, onSelect: () => downloadMarkdown() },
    { label: 'Keyboard shortcuts', icon: Keyboard, onSelect: () => (shortcutsOpen = true) },
    ...(readOnly
      ? []
      : [
          {
            label: 'Delete note',
            icon: Trash2,
            onSelect: () => {
              deleteError = '';
              deleteOpen = true;
            },
          },
        ]),
  ]);

  let loadKey = '';

  $effect(() => {
    const key = `${scope}:${projectId ?? ''}:${noteId}`;
    if (key !== loadKey) {
      loadKey = key;
      void loadNote();
    }
  });

  $effect(() => {
    const actions = note && !readOnly ? pageActions : null;
    shellChrome.set({ actions });
    return () => {
      if (shellChrome.actions === actions) shellChrome.actions = null;
    };
  });

  onMount(() => {
    if (!readOnly && !EditorComponent) {
      void loadEditor();
    }
  });

  onDestroy(() => {
    autosave?.destroy();
  });

  async function loadEditor(): Promise<void> {
    try {
      EditorComponent = await loadNoteEditor();
    } catch {
      editorError = 'Could not load the editor. Reload the page to try again.';
    }
  }

  async function loadNote(): Promise<void> {
    loading = true;
    loadError = '';
    notFound = false;
    try {
      const loaded = await notesApi.get(noteId);
      const expectedProject = scope === 'project' ? (projectId ?? null) : null;
      if (loaded.projectId !== expectedProject) {
        notFound = true;
        return;
      }
      applyLoadedNote(loaded);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) {
        notFound = true;
      } else {
        loadError = noteErrorMessage(error, 'Could not load this note.');
      }
    } finally {
      loading = false;
    }
  }

  function applyLoadedNote(loaded: NoteDto): void {
    note = loaded;
    titleDraft = loaded.title;
    bodyMd = loaded.bodyMd;
    savedAt = loaded.updatedAt;
    autosave?.destroy();
    if (readOnly) {
      autosave = null;
      return;
    }
    autosave = new NoteAutosave({
      noteId: loaded.id,
      initialVersion: loaded.version,
      initialTitle: loaded.title,
      initialBodyMd: loaded.bodyMd,
      save: notesApi.update,
      onSaved: (saved) => {
        if (saved.id !== noteId) return;
        note = saved;
        savedAt = saved.updatedAt;
        dispatchNoteSaved(saved);
      },
    });
  }

  function toggleMode(): void {
    mode = mode === 'rich' ? 'source' : 'rich';
  }

  function onTitleInput(event: Event): void {
    titleDraft = (event.currentTarget as HTMLInputElement).value;
    autosave?.update({ title: titleDraft });
  }

  function onTitleBlur(): void {
    if (!titleDraft.trim()) {
      titleDraft = 'Untitled note';
      autosave?.update({ title: titleDraft });
    }
  }

  function focusBody(): void {
    document
      .getElementById('note-editor-content')
      ?.querySelector<HTMLElement>('.ProseMirror')
      ?.focus();
  }

  function onBodyChange(value: string): void {
    bodyMd = value;
    autosave?.update({ bodyMd: value });
  }

  async function copyMarkdown(): Promise<void> {
    try {
      await navigator.clipboard.writeText(bodyMd);
      message = 'Note copied as Markdown.';
      messageTone = 'success';
    } catch {
      message = 'Could not copy to the clipboard.';
      messageTone = 'error';
    }
  }

  function downloadMarkdown(): void {
    const slug =
      titleDraft
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'note';
    const blob = new Blob([bodyMd], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${slug}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
    message = 'Markdown file downloaded.';
    messageTone = 'success';
  }

  async function deleteNote(): Promise<void> {
    if (deleteBusy) return;
    deleteBusy = true;
    deleteError = '';
    try {
      if (autosave) {
        autosave.destroy();
        autosave = null;
      }
      await notesApi.remove(noteId);
      // backHref is built from resolve(); the rule cannot follow the alias.
      // eslint-disable-next-line svelte/no-navigation-without-resolve
      await goto(backHref, { replaceState: true });
    } catch (error) {
      deleteError = noteErrorMessage(error, 'Could not delete this note.');
    } finally {
      deleteBusy = false;
    }
  }

  function openReload(): void {
    if (!autosave) return;
    const local = autosave.localContent;
    localCopy = local.bodyMd;
    localTitle = local.title;
    reloadOpen = true;
  }

  async function copyLocal(): Promise<void> {
    try {
      await navigator.clipboard.writeText(localCopy);
      message = 'Your local version was copied to the clipboard.';
      messageTone = 'success';
    } catch {
      message = 'Select the text above and copy it before reloading.';
      messageTone = 'info';
    }
  }

  function confirmReload(): void {
    if (!autosave) return;
    const server = autosave.applyConflictReload();
    note = server;
    titleDraft = server.title;
    bodyMd = server.bodyMd;
    savedAt = server.updatedAt;
    reloadToken += 1;
    reloadOpen = false;
    message = 'Reloaded their version.';
    messageTone = 'info';
  }

  async function overwriteConflict(): Promise<void> {
    if (!autosave) return;
    await autosave.overwriteConflict();
    if (!autosave.conflict && autosave.status === 'saved') {
      message = 'Your version overwrote theirs.';
      messageTone = 'success';
    }
  }

  async function publish(): Promise<void> {
    if (!note || publishBusy) return;
    publishBusy = true;
    publishError = '';
    try {
      if (autosave) {
        await autosave.flush();
        if (autosave.conflict) {
          publishError = 'Resolve the version conflict before making this note public.';
          return;
        }
        if (autosave.status === 'failed') {
          publishError = 'Save your changes before making this note public.';
          return;
        }
      }
      const published = await notesApi.publish(note.id);
      note = published;
      savedAt = published.updatedAt;
      autosave?.adoptVersion(published);
      dispatchNoteSaved(published);
      publishOpen = false;
      message = 'This note is now public to the project.';
      messageTone = 'success';
    } catch (error) {
      publishError = noteErrorMessage(error, 'Could not publish this note.');
    } finally {
      publishBusy = false;
    }
  }
</script>

{#snippet visibilityTrigger()}
  <span class="inline-flex items-center gap-1">
    {#if note?.visibility === 'private'}
      <Lock size={12} aria-hidden="true" />
    {:else}
      <Users size={12} aria-hidden="true" />
    {/if}
    {visibilityLabel}
  </span>
{/snippet}

{#snippet noteMenuTrigger()}
  <span
    class="inline-grid size-8 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text"
  >
    <MoreHorizontal size={18} aria-hidden="true" />
  </span>
{/snippet}

{#snippet pageActions()}
  <DropdownMenu
    label="Note actions"
    triggerLabel="Note actions"
    items={noteMenuItems}
    unstyledTrigger
    triggerClass="inline-grid size-8 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text"
    trigger={noteMenuTrigger}
  />
{/snippet}

<svelte:head>
  <title>{note ? `${note.title} · collab` : 'Note · collab'}</title>
</svelte:head>

<div class="note-page mx-auto w-full max-w-[46rem] px-4 pb-32 pt-8 sm:px-8">
  {#if loading}
    <div role="status" aria-busy="true" aria-label="Loading note" class="space-y-3">
      <Skeleton class="h-9 w-2/3" />
      <Skeleton class="h-4 w-40" />
      <Skeleton class="mt-6 h-40 w-full" />
    </div>
  {:else if notFound}
    <EmptyState
      title="Not found or you don't have access"
      description="This note may have been deleted, or it belongs to a different scope."
    >
      {#snippet icon()}<FileText size={28} aria-hidden="true" />{/snippet}
      {#snippet action()}
        <Button href={backHref} variant="secondary" size="sm">Back to notes</Button>
      {/snippet}
    </EmptyState>
  {:else if loadError}
    <div role="alert" class="space-y-2 rounded-lg bg-surface-raised p-3">
      <p class="text-sm">{loadError}</p>
      <Button variant="secondary" onclick={() => void loadNote()}>Try again</Button>
    </div>
  {:else if note}
    {#if readOnly}
      <p role="status" class="mb-4 rounded-lg bg-surface-raised px-3 py-2 text-sm text-text-muted">
        This project is archived. The note is read-only.
      </p>
    {/if}

    <header class="space-y-2">
      <label for="note-title" class="sr-only">Note title</label>
      <input
        id="note-title"
        class="w-full border-0 bg-transparent p-0 text-[2rem] font-semibold leading-tight tracking-tight text-text placeholder:text-text-subtle"
        placeholder="Untitled"
        value={titleDraft}
        readonly={readOnly}
        aria-readonly={readOnly}
        oninput={onTitleInput}
        onblur={onTitleBlur}
        onkeydown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          focusBody();
        }}
      />

      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-subtle">
        {#if canPublish}
          <DropdownMenu
            label="Visibility"
            triggerLabel="Change visibility"
            items={visibilityItems}
            unstyledTrigger
            triggerClass="inline-flex h-6 items-center gap-1 rounded px-1 text-xs text-text-subtle hover:bg-surface-hover hover:text-text"
            trigger={visibilityTrigger}
          />
        {:else}
          <span class="inline-flex items-center gap-1">
            {#if note.visibility === 'private'}
              <Lock size={12} aria-hidden="true" />
            {:else}
              <Users size={12} aria-hidden="true" />
            {/if}
            {visibilityLabel}
          </span>
        {/if}
        <span>Edited {formatUpdated(savedAt)}</span>
        <span>v{note.version}</span>
        {#if !readOnly}
          <span role="status" aria-live="polite" aria-atomic="true">{saveMessage}</span>
        {/if}
        {#if saveFailed}
          <Button variant="secondary" size="sm" onclick={() => autosave?.retry()}>
            Retry save
          </Button>
        {/if}
      </div>
    </header>

    {#if autosave?.conflict}
      <div
        role="alert"
        class="mt-5 flex flex-wrap items-center gap-2 rounded-lg bg-surface-raised px-3 py-2 text-sm"
      >
        <div class="min-w-0 flex-1">
          <p class="font-medium">Someone else edited this note.</p>
          <p class="text-text-muted">
            Reload their version (you can copy your local content first) or overwrite it with yours.
          </p>
        </div>
        <Button variant="secondary" onclick={openReload}>Reload their version</Button>
        <Button variant="danger" onclick={() => void overwriteConflict()}>Overwrite</Button>
      </div>
    {/if}

    <div class="mt-6">
      {#if readOnly}
        <MarkdownView markdown={note.bodyMd} class="markdown-note min-h-[55vh]" />
      {:else if EditorComponent}
        <EditorComponent
          {bodyMd}
          {readOnly}
          {reloadToken}
          {mode}
          ontogglemode={toggleMode}
          onchange={onBodyChange}
        />
      {:else if editorError}
        <div role="alert" class="space-y-2 rounded-lg bg-surface-raised p-3">
          <p class="text-sm">{editorError}</p>
          <Button variant="secondary" onclick={() => void loadEditor()}>Try again</Button>
        </div>
      {:else}
        <div role="status" aria-busy="true" aria-label="Loading editor" class="space-y-2">
          <Skeleton class="h-12 w-full" />
          <Skeleton class="h-40 w-full" />
        </div>
      {/if}
    </div>
  {:else}
    <EmptyState title="Note unavailable" description="Reload the page to try again." />
  {/if}
</div>

<Dialog
  bind:open={reloadOpen}
  title="Reload their version?"
  description="This replaces the editor with the server copy. Copy your local version first if you want to keep it."
>
  <div class="space-y-3">
    <p class="text-sm font-medium">{localTitle || 'Untitled note'}</p>
    <label for="local-note-copy" class="text-sm font-medium">Your local version</label>
    <textarea
      id="local-note-copy"
      class="min-h-40 w-full rounded-md border border-border bg-surface px-3 py-2 font-mono text-sm"
      readonly
      value={localCopy}></textarea>
    <div class="flex flex-wrap justify-end gap-2">
      <Button variant="secondary" onclick={() => void copyLocal()}>Copy my version</Button>
      <Button variant="secondary" onclick={() => (reloadOpen = false)}>Cancel</Button>
      <Button variant="danger" onclick={confirmReload}>Reload their version</Button>
    </div>
  </div>
</Dialog>

<Dialog
  bind:open={publishOpen}
  title="Make this note public?"
  description="Everyone in the project will be able to read this note. This cannot be undone."
>
  <div class="space-y-4">
    {#if publishError}
      <p role="alert" class="text-sm text-danger">{publishError}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (publishOpen = false)}>Cancel</Button>
      <Button loading={publishBusy} onclick={() => void publish()}>Make public</Button>
    </div>
  </div>
</Dialog>

<Dialog
  bind:open={deleteOpen}
  title="Delete note"
  description="This removes the note for everyone who can see it. It cannot be undone."
>
  <div class="space-y-4">
    <p class="text-sm">Delete “{titleDraft || 'Untitled'}”?</p>
    {#if deleteError}
      <p role="alert" class="text-sm text-danger">{deleteError}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (deleteOpen = false)}>Cancel</Button>
      <Button variant="danger" loading={deleteBusy} onclick={() => void deleteNote()}>
        Delete note
      </Button>
    </div>
  </div>
</Dialog>

<Dialog bind:open={shortcutsOpen} title="Keyboard shortcuts">
  <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
    <dt class="font-mono text-text-muted">Ctrl/Cmd+B</dt>
    <dd>Bold</dd>
    <dt class="font-mono text-text-muted">Ctrl/Cmd+I</dt>
    <dd>Italic</dd>
    <dt class="font-mono text-text-muted">Ctrl/Cmd+E</dt>
    <dd>Inline code</dd>
    <dt class="font-mono text-text-muted">Ctrl/Cmd+K</dt>
    <dd>Link</dd>
    <dt class="font-mono text-text-muted">Ctrl/Cmd+/</dt>
    <dd>Markdown source</dd>
    <dt class="font-mono text-text-muted">/</dt>
    <dd>Insert block menu</dd>
    <dt class="font-mono text-text-muted"># · ## · ###</dt>
    <dd>Heading</dd>
    <dt class="font-mono text-text-muted">- · 1. · [ ]</dt>
    <dd>List, numbered list, to-do</dd>
    <dt class="font-mono text-text-muted">&gt;</dt>
    <dd>Quote</dd>
  </dl>
  <div class="mt-4 flex justify-end">
    <Button variant="secondary" onclick={() => (shortcutsOpen = false)}>Close</Button>
  </div>
</Dialog>

<Toast {message} tone={messageTone} />
