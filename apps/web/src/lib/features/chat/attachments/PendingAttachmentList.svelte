<!--
  PendingAttachmentList: composer upload queue and shared-document chips.
  Keyboard: every row has a native Cancel/Remove button.
-->
<script lang="ts">
  import type { DocumentDto } from '@collab/shared';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
  import { formatBytes } from '$lib/features/documents/format';
  import { FileText, X } from 'lucide-svelte';
  import type { PendingUpload, UploadStatus } from './types';

  export interface PendingAttachmentListProps {
    uploads: PendingUpload[];
    shared: DocumentDto[];
    busy: boolean;
    oncancel: (id: string) => void;
    onremoveupload: (id: string) => void;
    onremoveshared: (documentId: string) => void;
  }

  let {
    uploads,
    shared,
    busy,
    oncancel,
    onremoveupload,
    onremoveshared,
  }: PendingAttachmentListProps = $props();

  function statusLabel(status: UploadStatus): string {
    switch (status) {
      case 'queued':
        return 'Waiting';
      case 'uploading':
        return 'Uploading';
      case 'done':
        return 'Ready';
      case 'error':
        return 'Failed';
      case 'cancelled':
        return 'Cancelled';
    }
  }
</script>

{#if uploads.length > 0 || shared.length > 0}
  <ul class="mb-2 flex list-none flex-wrap gap-2 p-0" aria-label="Pending attachments">
    {#each uploads as item (item.id)}
      <li class="max-w-64 rounded-md border border-border bg-surface p-2">
        <div class="flex items-start gap-2">
          {#if item.previewUrl}
            <img
              src={item.previewUrl}
              alt=""
              class="size-10 shrink-0 rounded-sm border border-border object-cover"
            />
          {:else}
            <span class="grid size-10 shrink-0 place-items-center rounded-sm bg-surface-raised">
              <FileText size={18} aria-hidden="true" class="text-text-muted" />
            </span>
          {/if}
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm text-text">{item.file.name}</p>
            <p class="text-xs text-text-muted">
              {formatBytes(item.file.size)} · {statusLabel(item.status)}
            </p>
            {#if item.error}
              <p role="alert" class="text-xs text-danger">{item.error}</p>
            {/if}
          </div>
          {#if item.status === 'queued' || item.status === 'uploading'}
            <button
              type="button"
              class="min-h-9 rounded-md border border-border px-2 text-xs text-text hover:bg-surface-raised"
              aria-label={`Cancel upload of ${item.file.name}`}
              onclick={() => oncancel(item.id)}
            >
              Cancel
            </button>
          {:else}
            <IconButton
              label={`Remove ${item.file.name}`}
              class="size-9"
              disabled={busy}
              onclick={() => onremoveupload(item.id)}
            >
              <X size={16} aria-hidden="true" />
            </IconButton>
          {/if}
        </div>
        {#if item.status === 'uploading' || item.status === 'done'}
          <ProgressBar
            value={item.progress}
            label={`${item.file.name} ${statusLabel(item.status).toLowerCase()}`}
            class="mt-2"
          />
        {/if}
      </li>
    {/each}

    {#each shared as document (document.id)}
      <li class="flex max-w-64 items-center gap-2 rounded-md border border-border bg-surface p-2">
        <FileText size={16} aria-hidden="true" class="shrink-0 text-text-muted" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm text-text">{document.name}</p>
          <p class="text-xs text-text-muted">
            Document · {formatBytes(document.sizeBytes)}
          </p>
        </div>
        <IconButton
          label={`Remove ${document.name}`}
          class="size-9"
          disabled={busy}
          onclick={() => onremoveshared(document.id)}
        >
          <X size={16} aria-hidden="true" />
        </IconButton>
      </li>
    {/each}
  </ul>
{/if}
