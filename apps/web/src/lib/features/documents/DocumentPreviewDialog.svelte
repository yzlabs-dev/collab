<!--
  DocumentPreviewDialog: sandboxed preview for PNG/JPEG/GIF/WebP/PDF.
  Images render in an <img>; PDFs render in a sandboxed iframe with no
  permissions, so embedded content cannot execute. Other types show only a
  download action.
  Keyboard: Dialog traps focus, Esc closes, focus returns to the trigger.
  Usage: <DocumentPreviewDialog bind:open {document} ondownload={download} />
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import { documentsApi } from '$lib/features/documents/api';
  import {
    canPreview,
    documentKind,
    documentKindLabel,
    formatBytes,
    formatDocumentDate,
  } from '$lib/features/documents/format';
  import type { DocumentDto } from '@collab/shared';
  import { Download, Lock, Globe } from 'lucide-svelte';

  export interface DocumentPreviewDialogProps {
    open?: boolean;
    document: DocumentDto | null;
    uploaderName?: string;
    ondownload: (document: DocumentDto) => void;
  }

  let {
    open = $bindable(false),
    document: doc,
    uploaderName = 'Unknown member',
    ondownload,
  }: DocumentPreviewDialogProps = $props();

  const previewable = $derived(doc ? canPreview(doc.mimeType) : false);
  const isPdf = $derived(doc?.mimeType.toLowerCase() === 'application/pdf');
  const kind = $derived(doc ? documentKind(doc.mimeType, doc.name) : 'file');
</script>

<Dialog bind:open title={doc?.name ?? 'Document'} description="Document preview">
  {#if doc}
    <div class="space-y-4">
      <div
        class="grid max-h-[60vh] place-items-center overflow-auto rounded-md border border-border bg-surface p-2"
      >
        {#if previewable && isPdf}
          <iframe
            sandbox=""
            src={documentsApi.previewUrl(doc.id)}
            title={`Preview of ${doc.name}`}
            class="h-[55vh] w-full rounded-sm border-0"
          ></iframe>
        {:else if previewable}
          <img
            src={documentsApi.previewUrl(doc.id)}
            alt={`Preview of ${doc.name}`}
            class="max-h-[55vh] max-w-full object-contain"
          />
        {:else}
          <p class="px-4 py-8 text-center text-sm text-text-muted">
            This file type cannot be previewed. Download it to open it on your device.
          </p>
        {/if}
      </div>

      <dl class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt class="text-text-muted">Type</dt>
        <dd>{documentKindLabel(kind)}</dd>
        <dt class="text-text-muted">Size</dt>
        <dd>{formatBytes(doc.sizeBytes)}</dd>
        <dt class="text-text-muted">Uploaded by</dt>
        <dd>{uploaderName}</dd>
        <dt class="text-text-muted">Uploaded</dt>
        <dd>
          <time datetime={new Date(doc.createdAt).toISOString()}>
            {formatDocumentDate(doc.createdAt)}
          </time>
        </dd>
        <dt class="text-text-muted">Visibility</dt>
        <dd class="inline-flex items-center gap-1">
          {#if doc.visibility === 'private'}
            <Lock size={14} aria-hidden="true" /> Private
          {:else}
            <Globe size={14} aria-hidden="true" /> Public
          {/if}
        </dd>
      </dl>

      <div class="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onclick={() => (open = false)}>Close</Button>
        <Button onclick={() => ondownload(doc)}>
          <Download size={16} aria-hidden="true" />
          Download
        </Button>
      </div>
    </div>
  {/if}
</Dialog>
