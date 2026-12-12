<!--
  DocumentList: grid or list container for DocumentItem rows.
  Keyboard: layout choice lives with the workspace toggle; each row keeps its
  own name button and actions menu.
  Usage: <DocumentList documents={items} view={view} uploaders={names} ... />
-->
<script lang="ts">
  import DocumentItem, { type DocumentView } from '$lib/features/documents/DocumentItem.svelte';
  import type { DocumentDto } from '@collab/shared';

  export interface DocumentListProps {
    documents: DocumentDto[];
    view: DocumentView;
    uploaders: ReadonlyMap<string, string>;
    readOnly?: boolean;
    canEdit: (document: DocumentDto) => boolean;
    canPublish: (document: DocumentDto) => boolean;
    onpreview: (document: DocumentDto) => void;
    ondownload: (document: DocumentDto) => void;
    onrename: (document: DocumentDto, name: string) => Promise<string | null>;
    onmove: (document: DocumentDto) => void;
    ondelete: (document: DocumentDto) => void;
    onpublish: (document: DocumentDto) => void;
    onchat: (document: DocumentDto) => void;
  }

  let {
    documents,
    view,
    uploaders,
    readOnly = false,
    canEdit,
    canPublish,
    onpreview,
    ondownload,
    onrename,
    onmove,
    ondelete,
    onpublish,
    onchat,
  }: DocumentListProps = $props();

  const containerClass = $derived(
    view === 'grid'
      ? 'grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3'
      : 'list-none divide-y divide-border rounded-lg border border-border bg-surface p-0',
  );
</script>

<ul class={containerClass}>
  {#each documents as document (document.id)}
    <DocumentItem
      {document}
      {view}
      {readOnly}
      uploaderName={uploaders.get(document.createdBy) ?? 'Unknown member'}
      canEdit={canEdit(document)}
      canPublish={canPublish(document)}
      {onpreview}
      {ondownload}
      {onrename}
      {onmove}
      {ondelete}
      {onpublish}
      {onchat}
    />
  {/each}
</ul>
