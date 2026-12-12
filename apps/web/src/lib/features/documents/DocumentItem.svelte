<!--
  DocumentItem: one document in grid or list form, with inline rename.
  Every pointer action has a menu equivalent, and a file can be moved without
  dragging through "Move to…". Keyboard: name opens the preview dialog, the
  actions menu handles rename/move/delete, Enter saves an inline rename and
  Esc cancels it.
  Usage: <DocumentItem {document} {view} {uploaderName} onpreview={open} ... />
-->
<script lang="ts">
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import DocumentTypeIcon from '$lib/features/documents/DocumentTypeIcon.svelte';
  import {
    documentKind,
    documentKindLabel,
    formatBytes,
    formatDocumentDate,
  } from '$lib/features/documents/format';
  import { cx } from '$lib/utils/classes';
  import type { DocumentDto } from '@collab/shared';
  import { Check, Download, Globe, Lock, MoreHorizontal, X } from 'lucide-svelte';

  export type DocumentView = 'grid' | 'list';

  export interface DocumentItemProps {
    document: DocumentDto;
    view: DocumentView;
    uploaderName: string;
    readOnly?: boolean;
    canEdit?: boolean;
    canPublish?: boolean;
    onpreview: (document: DocumentDto) => void;
    ondownload: (document: DocumentDto) => void;
    onrename: (document: DocumentDto, name: string) => Promise<string | null>;
    onmove: (document: DocumentDto) => void;
    ondelete: (document: DocumentDto) => void;
    onpublish: (document: DocumentDto) => void;
    onchat: (document: DocumentDto) => void;
  }

  let {
    document: doc,
    view,
    uploaderName,
    readOnly = false,
    canEdit = false,
    canPublish = false,
    onpreview,
    ondownload,
    onrename,
    onmove,
    ondelete,
    onpublish,
    onchat,
  }: DocumentItemProps = $props();

  const id = $props.id();
  const kind = $derived(documentKind(doc.mimeType, doc.name));
  const editable = $derived(!readOnly && canEdit);
  const publishable = $derived(!readOnly && canPublish && doc.visibility === 'private');
  const uploadedAt = $derived(new Date(doc.createdAt));

  let renaming = $state(false);
  let renameValue = $state('');
  let renameError = $state('');
  let renameBusy = $state(false);
  let renameInput = $state<HTMLInputElement | null>(null);

  $effect(() => {
    if (renaming) renameInput?.focus();
  });

  function startRename(): void {
    renameValue = doc.name;
    renameError = '';
    renaming = true;
  }

  function cancelRename(): void {
    if (renameBusy) return;
    renaming = false;
    renameError = '';
  }

  async function saveRename(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (renameBusy) return;
    const name = renameValue.trim();
    if (!name) {
      renameError = 'Enter a document name.';
      return;
    }
    if (name.length > 200) {
      renameError = 'Keep the name under 200 characters.';
      return;
    }
    renameBusy = true;
    renameError = '';
    const error = await onrename(doc, name);
    renameBusy = false;
    if (error) {
      renameError = error;
      return;
    }
    renaming = false;
  }

  function menuItems() {
    return [
      { label: 'Chat', onSelect: () => onchat(doc) },
      { label: 'Download', onSelect: () => ondownload(doc) },
      ...(editable
        ? [
            { label: 'Rename', onSelect: startRename },
            { label: 'Move to…', onSelect: () => onmove(doc) },
          ]
        : []),
      ...(publishable ? [{ label: 'Make public', onSelect: () => onpublish(doc) }] : []),
      ...(editable ? [{ label: 'Delete', onSelect: () => ondelete(doc) }] : []),
    ];
  }
</script>

<li
  class={cx(
    'bg-surface',
    view === 'grid'
      ? 'flex flex-col gap-3 rounded-lg border border-border p-3'
      : 'flex flex-wrap items-start gap-3 px-3 py-3',
  )}
  draggable={editable}
  ondragstart={(event) => {
    if (!editable) return;
    event.dataTransfer?.setData('application/x-collab-document', doc.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }}
>
  <div class={cx('flex min-w-0 items-start gap-3', view === 'grid' ? '' : 'flex-1')}>
    <span
      class="grid size-10 shrink-0 place-items-center rounded-md bg-surface-raised"
      aria-hidden="true"
    >
      <DocumentTypeIcon {kind} size={20} />
    </span>

    <div class="min-w-0 flex-1 space-y-1">
      {#if renaming}
        <form class="space-y-2" onsubmit={(event) => void saveRename(event)}>
          <label class="sr-only" for={`${id}-rename`}>New name for {doc.name}</label>
          <input
            bind:this={renameInput}
            bind:value={renameValue}
            id={`${id}-rename`}
            aria-label={`Rename ${doc.name}`}
            class="min-h-9 w-full rounded-md border border-border bg-surface px-2 text-sm text-text"
            onkeydown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                cancelRename();
              }
            }}
          />
          {#if renameError}
            <p role="alert" class="text-xs text-danger">{renameError}</p>
          {/if}
          <div class="flex gap-1">
            <IconButton label={`Save name for ${doc.name}`} type="submit" disabled={renameBusy}>
              <Check size={16} aria-hidden="true" />
            </IconButton>
            <IconButton label={`Cancel rename of ${doc.name}`} onclick={cancelRename}>
              <X size={16} aria-hidden="true" />
            </IconButton>
          </div>
        </form>
      {:else}
        <button
          type="button"
          class="block max-w-full truncate text-left font-medium text-text hover:text-accent focus-visible:outline-2 focus-visible:outline-focus-ring"
          onclick={() => onpreview(doc)}
        >
          {doc.name}
        </button>
      {/if}

      <p class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-muted">
        <span>{documentKindLabel(kind)}</span>
        <span aria-hidden="true">·</span>
        <span>{formatBytes(doc.sizeBytes)}</span>
        <span aria-hidden="true">·</span>
        <span>{uploaderName}</span>
        <span aria-hidden="true">·</span>
        <time datetime={uploadedAt.toISOString()}>{formatDocumentDate(doc.createdAt)}</time>
      </p>

      <p class="flex flex-wrap items-center gap-2 text-xs">
        {#if doc.visibility === 'private'}
          <span
            class="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-text-muted"
          >
            <Lock size={12} aria-hidden="true" />
            Private
          </span>
        {:else}
          <span
            class="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-text-muted"
          >
            <Globe size={12} aria-hidden="true" />
            Public
          </span>
        {/if}
      </p>
    </div>
  </div>

  <div class={cx('flex items-center gap-1', view === 'grid' ? 'mt-auto' : 'ml-auto')}>
    <IconButton label={`Download ${doc.name}`} onclick={() => ondownload(doc)}>
      <Download size={16} aria-hidden="true" />
    </IconButton>
    <DropdownMenu
      label="Document actions"
      triggerLabel={`Actions for ${doc.name}`}
      items={menuItems()}
      class="z-50 min-w-44 rounded-md border border-border bg-surface-raised p-1 shadow-md"
    >
      {#snippet trigger()}
        <MoreHorizontal size={16} aria-hidden="true" />
      {/snippet}
    </DropdownMenu>
  </div>
</li>
