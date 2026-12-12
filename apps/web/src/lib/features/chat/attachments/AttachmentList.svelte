<!--
  AttachmentList: message attachments as image thumbnails or file chips.
  Every item downloads through the authorized /files endpoint.
-->
<script lang="ts">
  import type { MessageAttachmentDto } from '@collab/shared';
  import { formatBytes } from '$lib/features/documents/format';
  import { FileText } from 'lucide-svelte';
  import { fileDownloadUrl, filePreviewUrl, isImageAttachment } from './types';

  export interface AttachmentListProps {
    attachments: MessageAttachmentDto[];
  }

  let { attachments }: AttachmentListProps = $props();
</script>

{#if attachments.length > 0}
  <ul class="mt-2 flex list-none flex-wrap gap-2 p-0" aria-label="Attachments">
    {#each attachments as attachment (attachment.fileId)}
      <li>
        {#if isImageAttachment(attachment)}
          <div class="max-w-56 rounded-md border border-border bg-surface p-1">
            <a
              href={fileDownloadUrl(attachment.fileId)}
              aria-label={`Download ${attachment.name}`}
              class="block"
            >
              <img
                src={filePreviewUrl(attachment.fileId)}
                alt={attachment.name}
                loading="lazy"
                class="max-h-40 max-w-full rounded-sm object-contain"
              />
            </a>
            <p class="mt-1 truncate px-1 text-xs text-text-muted">
              {attachment.name} · {formatBytes(attachment.sizeBytes)}
            </p>
          </div>
        {:else}
          <a
            href={fileDownloadUrl(attachment.fileId)}
            class="flex min-h-11 max-w-72 items-center gap-2 rounded-md border border-border bg-surface px-2 text-sm text-text hover:bg-surface-raised"
            aria-label={`Download ${attachment.name}, ${formatBytes(attachment.sizeBytes)}`}
          >
            <FileText size={18} aria-hidden="true" class="shrink-0 text-text-muted" />
            <span class="min-w-0 flex-1 truncate">{attachment.name}</span>
            <span class="shrink-0 text-xs text-text-muted">
              {formatBytes(attachment.sizeBytes)}
            </span>
          </a>
        {/if}
      </li>
    {/each}
  </ul>
{/if}
