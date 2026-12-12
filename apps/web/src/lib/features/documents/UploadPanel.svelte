<!--
  UploadPanel: upload target, visibility and the per-file queue.
  Files go into the selected folder. Progress is announced politely at
  milestones; Cancel aborts the real request. Personal uploads are always
  private, so no visibility choice is shown there.
  Keyboard: the dropzone exposes a native picker button; every queue row has
  its own Cancel or Dismiss button.
  Usage: <UploadPanel scope="project" {projectId} {folderId} onuploaded={refresh} />
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
  import UploadDropzone from '$lib/features/documents/UploadDropzone.svelte';
  import { documentsApi } from '$lib/features/documents/api';
  import { documentErrorMessage } from '$lib/features/documents/errors';
  import { formatBytes } from '$lib/features/documents/format';
  import type { DocumentDto, Visibility } from '@collab/shared';
  import { onDestroy } from 'svelte';
  import { Lock, X } from 'lucide-svelte';

  export interface UploadPanelProps {
    scope: 'project' | 'personal';
    projectId?: string;
    folderId: string | null;
    folderName?: string | null;
    readOnly?: boolean;
    onuploaded?: (document: DocumentDto) => void;
  }

  type UploadStatus = 'queued' | 'uploading' | 'done' | 'error' | 'cancelled';

  interface UploadItem {
    id: string;
    file: File;
    status: UploadStatus;
    progress: number;
    error: string;
  }

  let {
    scope,
    projectId,
    folderId,
    folderName = null,
    readOnly = false,
    onuploaded,
  }: UploadPanelProps = $props();

  const id = $props.id();
  let items = $state<UploadItem[]>([]);
  let chosenVisibility = $state<Visibility>('public');
  let announcement = $state('');
  let activeId = $state<string | null>(null);
  let sequence = 0;
  let destroyed = false;
  const controllers: Record<string, AbortController> = {};

  const visibility = $derived<Visibility>(scope === 'personal' ? 'private' : chosenVisibility);

  onDestroy(() => {
    destroyed = true;
    for (const controller of Object.values(controllers)) controller.abort();
    for (const key of Object.keys(controllers)) delete controllers[key];
  });

  const activeCount = $derived(
    items.filter((item) => item.status === 'uploading' || item.status === 'queued').length,
  );
  const finishedCount = $derived(
    items.filter(
      (item) => item.status === 'done' || item.status === 'cancelled' || item.status === 'error',
    ).length,
  );

  function announce(message: string): void {
    if (destroyed) return;
    announcement = message;
  }

  function statusLabel(item: UploadItem): string {
    switch (item.status) {
      case 'queued':
        return 'Waiting';
      case 'uploading':
        return 'Uploading';
      case 'done':
        return 'Uploaded';
      case 'error':
        return 'Failed';
      case 'cancelled':
        return 'Cancelled';
    }
  }

  function addFiles(files: File[]): void {
    if (readOnly) return;
    for (const file of files) {
      items.push({
        id: `upload-${++sequence}`,
        file,
        status: 'queued',
        progress: 0,
        error: '',
      });
    }
    if (files.length > 0) {
      announce(
        `${files.length} ${files.length === 1 ? 'file' : 'files'} added to the upload queue.`,
      );
      void pump();
    }
  }

  async function pump(): Promise<void> {
    if (activeId || readOnly || destroyed) return;
    const next = items.find((item) => item.status === 'queued');
    if (!next) return;

    activeId = next.id;
    next.status = 'uploading';
    next.progress = 0;
    next.error = '';
    const controller = new AbortController();
    controllers[next.id] = controller;
    let announcedStep = 0;
    announce(`Uploading ${next.file.name}.`);

    try {
      const created = await documentsApi.upload(next.file, {
        projectId: scope === 'project' ? projectId : undefined,
        folderId,
        visibility: scope === 'project' ? visibility : undefined,
        onProgress: (percent) => {
          next.progress = percent;
          const step = Math.floor(percent / 25);
          if (step > announcedStep && percent < 100) {
            announcedStep = step;
            announce(`Uploading ${next.file.name}: ${percent} percent.`);
          }
        },
        signal: controller.signal,
      });
      next.status = 'done';
      next.progress = 100;
      announce(`Uploaded ${created.name}.`);
      onuploaded?.(created);
    } catch (error) {
      if (controller.signal.aborted) {
        next.status = 'cancelled';
        next.error = '';
        announce(`Upload cancelled: ${next.file.name}.`);
      } else {
        next.status = 'error';
        next.error = documentErrorMessage(error, 'Could not upload this file.');
        announce(`Upload failed: ${next.file.name}. ${next.error}`);
      }
    } finally {
      delete controllers[next.id];
      activeId = null;
      if (!destroyed && items.some((item) => item.status === 'queued')) void pump();
    }
  }

  function cancel(item: UploadItem): void {
    if (item.status === 'queued') {
      item.status = 'cancelled';
      announce(`Removed ${item.file.name} from the queue.`);
      return;
    }
    controllers[item.id]?.abort();
  }

  function dismiss(itemId: string): void {
    items = items.filter((item) => item.id !== itemId);
  }

  function clearFinished(): void {
    items = items.filter(
      (item) => item.status !== 'done' && item.status !== 'cancelled' && item.status !== 'error',
    );
  }
</script>

{#if readOnly}
  <p role="status" class="rounded-md border border-warning bg-surface-raised px-3 py-2 text-sm">
    This project is archived. Uploads, moves and edits are disabled until an admin unarchives it.
  </p>
{:else}
  <section
    class="space-y-3 rounded-lg border border-border bg-surface p-3"
    aria-labelledby={`${id}-heading`}
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 id={`${id}-heading`} class="text-sm font-semibold">Upload documents</h3>
        <p class="text-xs text-text-muted">
          {folderName ? `Uploads go into “${folderName}”.` : 'Uploads go to the top level.'}
        </p>
      </div>
      {#if scope === 'project'}
        <label class="flex items-center gap-2 text-sm">
          <span class="font-medium">Visibility</span>
          <select
            class="min-h-11 rounded-md border border-border bg-surface px-2 text-sm text-text"
            bind:value={chosenVisibility}
          >
            <option value="public">Public to project</option>
            <option value="private">Private to me</option>
          </select>
        </label>
      {:else}
        <p class="inline-flex items-center gap-1 text-sm text-text-muted">
          <Lock size={14} aria-hidden="true" />
          Private to you
        </p>
      {/if}
    </div>

    <UploadDropzone onselect={addFiles} />

    <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>

    {#if items.length > 0}
      <div class="flex items-center justify-between gap-2 text-xs text-text-muted">
        <p>
          {activeCount > 0
            ? `${activeCount} ${activeCount === 1 ? 'file' : 'files'} in progress`
            : 'No uploads in progress'}
        </p>
        {#if finishedCount > 0}
          <Button variant="ghost" onclick={clearFinished}>Clear finished</Button>
        {/if}
      </div>
      <ul class="list-none space-y-2 p-0">
        {#each items as item (item.id)}
          <li class="rounded-md border border-border p-2">
            <div class="flex items-start gap-2">
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">{item.file.name}</p>
                <p class="text-xs text-text-muted">
                  {formatBytes(item.file.size)} · {statusLabel(item)}
                </p>
                {#if item.error}
                  <p role="alert" class="mt-1 text-xs text-danger">{item.error}</p>
                {/if}
              </div>
              {#if item.status === 'uploading' || item.status === 'queued'}
                <Button
                  variant="secondary"
                  onclick={() => cancel(item)}
                  aria-label={`Cancel upload of ${item.file.name}`}
                >
                  Cancel
                </Button>
              {:else}
                <IconButton label={`Dismiss ${item.file.name}`} onclick={() => dismiss(item.id)}>
                  <X size={16} aria-hidden="true" />
                </IconButton>
              {/if}
            </div>
            {#if item.status === 'uploading' || item.status === 'done'}
              <ProgressBar
                value={item.progress}
                label={item.status === 'done'
                  ? `Uploaded ${item.file.name}`
                  : `Uploading ${item.file.name}`}
                class="mt-2"
              />
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}
