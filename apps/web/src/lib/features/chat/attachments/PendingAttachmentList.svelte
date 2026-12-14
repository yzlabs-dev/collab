<!--
  PendingAttachmentList: composer upload queue and shared-document chips.
  Keyboard: every row has a native Cancel/Remove button.
-->
<script lang="ts">
  import type { DocumentDto } from '@collab/shared';
  import IconButton from '$lib/components/ui/IconButton.svelte';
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
  <ul class="flex list-none flex-wrap gap-1.5 px-2 pt-2" aria-label="Pending attachments">
    {#each uploads as item (item.id)}
      <li class="flex min-w-0 max-w-72 items-center gap-2 rounded-lg bg-surface px-2 py-1.5">
        {#if item.previewUrl}
          <img src={item.previewUrl} alt="" class="size-7 shrink-0 rounded object-cover" />
        {:else}
          <span class="grid size-7 shrink-0 place-items-center rounded bg-surface-active">
            <FileText size={15} aria-hidden="true" class="text-text-muted" />
          </span>
        {/if}
        <div class="min-w-0 flex-1">
          <p class="truncate text-xs text-text">{item.file.name}</p>
          <p class="text-[11px] text-text-muted">
            {formatBytes(item.file.size)} · {statusLabel(item.status)}
          </p>
          {#if item.status === 'uploading' || item.status === 'done'}
            <progress
              value={item.progress}
              max="100"
              aria-label={`${item.file.name} ${statusLabel(item.status).toLowerCase()}`}
              class="sr-only"
            ></progress>
            <div
              class="mt-1 h-0.5 overflow-hidden rounded-full bg-surface-active"
              aria-hidden="true"
            >
              <div class="h-full rounded-full bg-accent" style={`width:${item.progress}%`}></div>
            </div>
          {/if}
          {#if item.error}
            <p role="alert" class="text-xs text-danger">{item.error}</p>
          {/if}
        </div>
        {#if item.status === 'queued' || item.status === 'uploading'}
          <button
            type="button"
            class="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-text-muted hover:bg-surface-hover hover:text-text"
            aria-label={`Cancel upload of ${item.file.name}`}
            onclick={() => oncancel(item.id)}
          >
            Cancel
          </button>
        {:else}
          <IconButton
            label={`Remove ${item.file.name}`}
            class="size-6 coarse:size-9"
            disabled={busy}
            onclick={() => onremoveupload(item.id)}
          >
            <X size={14} aria-hidden="true" />
          </IconButton>
        {/if}
      </li>
    {/each}

    {#each shared as document (document.id)}
      <li class="flex min-w-0 max-w-72 items-center gap-2 rounded-lg bg-surface px-2 py-1.5">
        <span class="grid size-7 shrink-0 place-items-center rounded bg-surface-active">
          <FileText size={15} aria-hidden="true" class="text-text-muted" />
        </span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-xs text-text">{document.name}</p>
          <p class="text-[11px] text-text-muted">Document · {formatBytes(document.sizeBytes)}</p>
        </div>
        <IconButton
          label={`Remove ${document.name}`}
          class="size-6 coarse:size-9"
          disabled={busy}
          onclick={() => onremoveshared(document.id)}
        >
          <X size={14} aria-hidden="true" />
        </IconButton>
      </li>
    {/each}
  </ul>
{/if}
