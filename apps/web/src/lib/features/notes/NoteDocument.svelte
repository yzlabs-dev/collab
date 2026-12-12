<!--
  NoteDocument: one note for a project or personal scope. Loads the note, owns
  the versioned 1.5 s autosave (NOTE-03), the conflict banner and the publish
  confirmation. The Tiptap editor is passed in lazily by the route loader; the
  archived read-only path renders through the shared sanitizing renderer.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import { ApiRequestError } from '$lib/api/json';
  import { noteErrorMessage } from '$lib/features/notes/errors';
  import { formatUpdated } from '$lib/features/notes/format';
  import { NoteAutosave } from '$lib/features/notes/autosave.svelte';
  import { notesApi } from '$lib/features/notes/api';
  import { unsavedDrafts } from '$lib/features/pwa/drafts.svelte';
  import { loadNoteEditor, type NoteEditorComponent } from '$lib/features/notes/editor/loader';
  import MarkdownView from '$lib/markdown/MarkdownView.svelte';
  import { session } from '$lib/stores/session.svelte';
  import type { NoteDto } from '@collab/shared';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { ArrowLeft, FileText, Lock, Users } from 'lucide-svelte';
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

  $effect(() => {
    if (injectedEditor) EditorComponent = injectedEditor;
  });

  $effect(() => {
    const key = `note:${scope}:${noteId}`;
    unsavedDrafts.set(key, autosave?.pending ?? false);
    return () => unsavedDrafts.clear(key);
  });

  let reloadOpen = $state(false);
  let localCopy = $state('');
  let localTitle = $state('');
  let publishOpen = $state(false);
  let publishBusy = $state(false);
  let publishError = $state('');
  let message = $state('');
  let messageTone = $state<'info' | 'success' | 'error'>('info');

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

  let loadKey = '';

  $effect(() => {
    const key = `${scope}:${projectId ?? ''}:${noteId}`;
    if (key !== loadKey) {
      loadKey = key;
      void loadNote();
    }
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
      },
    });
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

  function onBodyChange(value: string): void {
    bodyMd = value;
    autosave?.update({ bodyMd: value });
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

<svelte:head>
  <title>{note ? `${note.title} · collab` : 'Note · collab'}</title>
</svelte:head>

<section class="space-y-4">
  <a
    href={backHref}
    class="inline-flex min-h-11 items-center gap-1 text-sm text-text-muted hover:text-text"
  >
    <ArrowLeft size={16} aria-hidden="true" />
    Back to notes
  </a>

  {#if loading}
    <div role="status" aria-busy="true" aria-label="Loading note" class="space-y-3">
      <Skeleton class="h-8 w-2/3" />
      <Skeleton class="h-40 w-full" />
    </div>
  {:else if notFound}
    <EmptyState
      title="Not found or you don't have access"
      description="This note may have been deleted, or it belongs to a different scope."
    >
      {#snippet icon()}<FileText size={28} aria-hidden="true" />{/snippet}
      {#snippet action()}
        <a
          href={backHref}
          class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-surface-raised"
        >
          Back to notes
        </a>
      {/snippet}
    </EmptyState>
  {:else if loadError}
    <div role="alert" class="space-y-2 rounded-md border border-danger p-3">
      <p class="text-sm">{loadError}</p>
      <Button variant="secondary" onclick={() => void loadNote()}>Try again</Button>
    </div>
  {:else if note}
    {#if readOnly}
      <p role="status" class="rounded-md border border-warning bg-surface-raised px-3 py-2 text-sm">
        This project is archived. The note is read-only.
      </p>
    {/if}

    <header class="space-y-2">
      <label for="note-title" class="sr-only">Note title</label>
      <input
        id="note-title"
        class="w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-2xl font-semibold text-text focus:border-border focus:bg-surface"
        value={titleDraft}
        readonly={readOnly}
        aria-readonly={readOnly}
        oninput={onTitleInput}
        onblur={onTitleBlur}
      />

      <div class="flex flex-wrap items-center gap-3 text-xs text-text-muted">
        <span
          class="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5"
          aria-label={`Visibility: ${note.visibility === 'private' ? 'Private' : 'Public'}`}
        >
          {#if note.visibility === 'private'}
            <Lock size={12} aria-hidden="true" />
            Private
          {:else}
            <Users size={12} aria-hidden="true" />
            Public
          {/if}
        </span>
        <span>Updated {formatUpdated(savedAt)}</span>
        <span>Version {note.version}</span>
        {#if canPublish}
          <Button variant="secondary" onclick={() => (publishOpen = true)}>Make public</Button>
        {/if}
        {#if !readOnly && autosave}
          <span role="status" aria-live="polite" aria-atomic="true" class="ml-auto">
            {saveMessage}
          </span>
          {#if autosave.status === 'failed'}
            <Button variant="secondary" onclick={() => autosave?.retry()}>Retry save</Button>
          {/if}
        {/if}
      </div>
    </header>

    {#if autosave?.conflict}
      <div
        role="alert"
        class="flex flex-wrap items-center gap-2 rounded-md border border-warning bg-surface-raised px-3 py-2 text-sm"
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

    {#if readOnly}
      <MarkdownView
        markdown={note.bodyMd}
        class="min-h-64 rounded-lg border border-border bg-surface px-4 py-3"
      />
    {:else if EditorComponent}
      <EditorComponent {bodyMd} {readOnly} {reloadToken} onchange={onBodyChange} />
    {:else if editorError}
      <div role="alert" class="space-y-2 rounded-md border border-danger p-3">
        <p class="text-sm">{editorError}</p>
        <Button variant="secondary" onclick={() => void loadEditor()}>Try again</Button>
      </div>
    {:else}
      <div role="status" aria-busy="true" aria-label="Loading editor" class="space-y-2">
        <Skeleton class="h-12 w-full" />
        <Skeleton class="h-40 w-full" />
      </div>
    {/if}
  {:else}
    <EmptyState title="Note unavailable" description="Reload the page to try again." />
  {/if}
</section>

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

<Toast {message} tone={messageTone} />
