<!--
  Composer: multi-line chat input with files. Enter sends, Shift+Enter inserts a
  newline. Drafts persist per channel. Files upload with progress and can be
  cancelled; images preview locally before sending. In DMs a document picker
  shares a readable document through the message.
  Keyboard: native textarea, Attach and Send buttons, and a drop/paste
  alternative that is never the only way to attach.
-->
<script lang="ts">
  import type { DocumentDto, FileDto } from '@collab/shared';
  import { MAX_UPLOAD_BYTES, MESSAGE_MAX_ATTACHMENTS, MESSAGE_MAX_CHARS } from '@collab/shared';
  import { chatDrafts } from './drafts.svelte';
  import { validateUploadFiles } from '$lib/features/documents/validation';
  import { Paperclip } from 'lucide-svelte';
  import { onDestroy } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import DocumentSharePicker from './attachments/DocumentSharePicker.svelte';
  import PendingAttachmentList from './attachments/PendingAttachmentList.svelte';
  import { attachmentFromDocument, attachmentFromFile } from './attachments/types';
  import type { PendingUpload, SendAttachments } from './attachments/types';
  import { uploadChatFile } from './attachments/upload';
  import { formatBytes } from '$lib/features/documents/format';

  export interface ComposerProps {
    channelId: string;
    channelKind?: 'project' | 'workspace' | 'dm' | 'side';
    onsend: (body: string, attachments: SendAttachments) => Promise<void> | void;
    disabledReason?: string;
    placeholder?: string;
  }

  let {
    channelId,
    channelKind = 'workspace',
    onsend,
    disabledReason = '',
    placeholder = 'Write a message',
  }: ComposerProps = $props();

  const generatedId = $props.id();
  const inputId = `${generatedId}-message`;
  const helpId = `${generatedId}-help`;
  const disabled = $derived(Boolean(disabledReason));
  const canShareDocument = $derived(channelKind === 'dm');

  let text = $state('');
  let error = $state('');
  let sending = $state(false);
  let uploads = $state<PendingUpload[]>([]);
  let shared = $state<DocumentDto[]>([]);
  let validationErrors = $state<string[]>([]);
  let announcement = $state('');
  let shareOpen = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);
  let dragging = $state(false);
  let activeUploadId = $state<string | null>(null);
  let sequence = 0;
  let destroyed = false;

  const controllers = new SvelteMap<string, AbortController>();

  const uploadBusy = $derived(
    uploads.some((item) => item.status === 'queued' || item.status === 'uploading'),
  );
  const activeAttachmentCount = $derived(
    uploads.filter(
      (item) => item.status === 'queued' || item.status === 'uploading' || item.status === 'done',
    ).length + shared.length,
  );
  const remainingSlots = $derived(Math.max(0, MESSAGE_MAX_ATTACHMENTS - activeAttachmentCount));
  const canSend = $derived(
    !disabled && !sending && !uploadBusy && (text.trim().length > 0 || activeAttachmentCount > 0),
  );

  $effect(() => {
    const id = channelId;
    text = chatDrafts.get(id);
    error = '';
  });

  let previousChannel = '';
  $effect(() => {
    const id = channelId;
    if (id === previousChannel) return;
    previousChannel = id;
    resetAttachments();
    validationErrors = [];
  });

  onDestroy(() => {
    destroyed = true;
    for (const controller of controllers.values()) controller.abort();
    controllers.clear();
    releasePreviews(uploads);
  });

  function releasePreviews(items: PendingUpload[]): void {
    for (const item of items) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
  }

  function resetAttachments(): void {
    for (const controller of controllers.values()) controller.abort();
    controllers.clear();
    activeUploadId = null;
    releasePreviews(uploads);
    uploads = [];
    shared = [];
  }

  function onInput(event: Event): void {
    text = (event.currentTarget as HTMLTextAreaElement).value;
    chatDrafts.set(channelId, text);
  }

  function addFiles(files: Iterable<File>): void {
    if (disabled) return;
    const list = [...files];
    if (list.length === 0) return;

    const { accepted, rejected } = validateUploadFiles(list);
    const messages = rejected.map((item) => item.message);
    const room = Math.max(
      0,
      MESSAGE_MAX_ATTACHMENTS -
        (uploads.filter((item) => item.status !== 'cancelled' && item.status !== 'error').length +
          shared.length),
    );
    if (accepted.length > room) {
      messages.push(
        room === 0
          ? `At most ${MESSAGE_MAX_ATTACHMENTS} attachments can be attached to one message.`
          : `Only ${room} more ${room === 1 ? 'attachment fits' : 'attachments fit'} on this message.`,
      );
    }
    validationErrors = messages;
    const chosen = accepted.slice(0, room);
    if (chosen.length === 0) return;

    for (const file of chosen) {
      uploads.push({
        id: `upload-${++sequence}`,
        file,
        status: 'queued',
        progress: 0,
        error: '',
        uploaded: null,
        previewUrl:
          file.type.toLowerCase().startsWith('image/') && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(file)
            : '',
      });
    }
    announce(`${chosen.length} ${chosen.length === 1 ? 'file' : 'files'} added.`);
    void pump();
  }

  async function pump(): Promise<void> {
    if (activeUploadId || disabled || destroyed) return;
    const next = uploads.find((item) => item.status === 'queued');
    if (!next) return;

    activeUploadId = next.id;
    next.status = 'uploading';
    next.progress = 0;
    next.error = '';
    const controller = new AbortController();
    controllers.set(next.id, controller);
    try {
      const uploaded: FileDto = await uploadChatFile(next.file, {
        signal: controller.signal,
        onProgress: (percent) => {
          next.progress = percent;
        },
      });
      next.uploaded = uploaded;
      next.status = 'done';
      next.progress = 100;
      announce(`Uploaded ${next.file.name}.`);
    } catch (cause) {
      if (controller.signal.aborted) {
        next.status = 'cancelled';
        announce(`Upload cancelled: ${next.file.name}.`);
      } else {
        next.status = 'error';
        next.error = cause instanceof Error ? cause.message : 'Could not upload this file.';
        announce(`Upload failed: ${next.file.name}. ${next.error}`);
      }
    } finally {
      controllers.delete(next.id);
      activeUploadId = null;
      if (!destroyed) void pump();
    }
  }

  function cancelUpload(id: string): void {
    const item = uploads.find((entry) => entry.id === id);
    if (!item) return;
    if (item.status === 'queued') {
      item.status = 'cancelled';
      announce(`Removed ${item.file.name} from the upload queue.`);
      return;
    }
    controllers.get(id)?.abort();
  }

  function removeUpload(id: string): void {
    const item = uploads.find((entry) => entry.id === id);
    if (!item) return;
    controllers.get(id)?.abort();
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    uploads = uploads.filter((entry) => entry.id !== id);
  }

  function addSharedDocument(document: DocumentDto): void {
    if (shared.some((item) => item.id === document.id)) return;
    if (activeAttachmentCount >= MESSAGE_MAX_ATTACHMENTS) {
      validationErrors = [`At most ${MESSAGE_MAX_ATTACHMENTS} attachments are allowed.`];
      return;
    }
    validationErrors = [];
    shared = [...shared, document];
    announce(`${document.name} added to the message.`);
  }

  function removeSharedDocument(documentId: string): void {
    shared = shared.filter((item) => item.id !== documentId);
  }

  function payload(): SendAttachments {
    const done = uploads.filter(
      (item): item is PendingUpload & { uploaded: FileDto } =>
        item.status === 'done' && item.uploaded !== null,
    );
    return {
      attachmentFileIds: done.map((item) => item.uploaded.id),
      shareDocumentIds: shared.map((document) => document.id),
      attachments: [
        ...done.map((item) => attachmentFromFile(item.uploaded)),
        ...shared.map(attachmentFromDocument),
      ],
    };
  }

  async function submit(): Promise<void> {
    if (disabled || sending || uploadBusy) return;
    const attachments = payload();
    const body = text.trim();
    if (!body && attachments.attachments.length === 0) return;

    const saved = text;
    sending = true;
    error = '';
    text = '';
    chatDrafts.clear(channelId);
    try {
      await onsend(body, attachments);
      resetAttachments();
      validationErrors = [];
    } catch (cause) {
      text = saved;
      chatDrafts.set(channelId, saved);
      error = cause instanceof Error ? cause.message : 'Could not send the message.';
    } finally {
      sending = false;
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    void submit();
  }

  function onPaste(event: ClipboardEvent): void {
    const files = event.clipboardData?.files;
    if (files && files.length > 0) {
      event.preventDefault();
      addFiles(files);
    }
  }

  function onDragOver(event: DragEvent): void {
    if (disabled || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    dragging = true;
  }

  function onDragLeave(event: DragEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && (event.currentTarget as Node).contains(next)) return;
    dragging = false;
  }

  function onDrop(event: DragEvent): void {
    event.preventDefault();
    dragging = false;
    if (disabled) return;
    addFiles(event.dataTransfer?.files ?? []);
  }

  function announce(message: string): void {
    if (destroyed) return;
    announcement = message;
  }
</script>

<div
  class={dragging ? 'rounded-md border border-accent bg-surface-raised p-1' : ''}
  role="group"
  aria-label="Message composer"
  ondragover={onDragOver}
  ondragleave={onDragLeave}
  ondrop={onDrop}
>
  {#if disabled}
    <p id={helpId} class="mb-2 text-sm text-warning">{disabledReason}</p>
  {:else}
    <p id={helpId} class="mb-2 text-xs text-text-muted">
      Enter sends. Shift+Enter adds a new line. Paste or drop files to attach them.
    </p>
  {/if}
  {#if error}
    <p role="alert" class="mb-2 text-sm text-danger">{error}</p>
  {/if}
  {#if validationErrors.length > 0}
    <ul role="alert" class="mb-2 list-none space-y-1 p-0 text-sm text-danger">
      {#each validationErrors as message, index (index)}
        <li>{message}</li>
      {/each}
    </ul>
  {/if}

  <PendingAttachmentList
    {uploads}
    {shared}
    busy={sending}
    oncancel={cancelUpload}
    onremoveupload={removeUpload}
    onremoveshared={removeSharedDocument}
  />

  <form
    class="flex items-end gap-2"
    onsubmit={(event) => {
      event.preventDefault();
      void submit();
    }}
  >
    <div class="flex flex-col gap-1">
      <input
        bind:this={fileInput}
        type="file"
        multiple
        class="sr-only"
        aria-label="Choose files to attach"
        {disabled}
        tabindex="-1"
        onchange={(event) => {
          addFiles(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
        }}
      />
      <button
        type="button"
        class="grid size-11 place-items-center rounded-md border border-border text-text-muted hover:bg-surface-raised hover:text-text disabled:cursor-not-allowed disabled:opacity-60"
        aria-label="Attach files"
        title={`Attach files (max ${formatBytes(MAX_UPLOAD_BYTES)} each)`}
        {disabled}
        onclick={() => fileInput?.click()}
      >
        <Paperclip size={18} aria-hidden="true" />
      </button>
    </div>
    <label for={inputId} class="sr-only">Message</label>
    <textarea
      id={inputId}
      rows="2"
      class="min-h-11 flex-1 resize-y rounded-md border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted disabled:cursor-not-allowed disabled:opacity-60"
      {placeholder}
      maxlength={MESSAGE_MAX_CHARS}
      {disabled}
      aria-describedby={helpId}
      bind:value={text}
      oninput={onInput}
      onkeydown={onKeydown}
      onpaste={onPaste}></textarea>
    <div class="flex flex-col gap-1">
      {#if canShareDocument}
        <button
          type="button"
          class="min-h-9 rounded-md border border-border px-2 text-xs text-text-muted hover:bg-surface-raised hover:text-text disabled:opacity-60"
          {disabled}
          onclick={() => (shareOpen = true)}
        >
          Share document
        </button>
      {/if}
      <button
        type="submit"
        class="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-accent-text hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
        disabled={!canSend}
      >
        {sending ? 'Sending…' : uploadBusy ? 'Uploading…' : 'Send'}
      </button>
    </div>
  </form>

  {#if uploadBusy}
    <p class="mt-1 text-xs text-text-muted">Wait for uploads to finish before sending.</p>
  {/if}
  <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
</div>

{#if canShareDocument}
  <DocumentSharePicker
    bind:open={shareOpen}
    selectedIds={shared.map((document) => document.id)}
    remaining={remainingSlots}
    onselect={addSharedDocument}
  />
{/if}
