<!--
  DocumentSharePicker: lists personal and project documents the member can
  read so a copy can be shared into a DM. The original document is untouched.
-->
<script lang="ts">
  import type { DocumentDto } from '@collab/shared';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import { documentsApi } from '$lib/features/documents/api';
  import { formatBytes } from '$lib/features/documents/format';
  import { projects } from '$lib/features/projects/store.svelte';
  import { FileText } from 'lucide-svelte';

  export interface DocumentSharePickerProps {
    open?: boolean;
    selectedIds: string[];
    remaining: number;
    onselect: (document: DocumentDto) => void;
  }

  interface DocumentGroup {
    key: string;
    label: string;
    documents: DocumentDto[];
  }

  let {
    open = $bindable(false),
    selectedIds,
    remaining,
    onselect,
  }: DocumentSharePickerProps = $props();

  let groups = $state<DocumentGroup[]>([]);
  let loading = $state(false);
  let error = $state('');
  let search = $state('');
  let wasOpen = false;
  let loadedOnce = false;

  const filtered = $derived(
    groups
      .map((group) => ({
        ...group,
        documents: group.documents.filter((document) =>
          document.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
        ),
      }))
      .filter((group) => group.documents.length > 0),
  );

  $effect(() => {
    if (open && !wasOpen) {
      wasOpen = true;
      if (!loadedOnce) void load();
    }
    if (!open) wasOpen = false;
  });

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      await projects.load();
      const projectIds = projects.items
        .filter((project) => project.status === 'active')
        .map((project) => project.id);
      const results = await Promise.allSettled([
        documentsApi.list({ scope: 'personal', limit: 100 }),
        ...projectIds.map((projectId) =>
          documentsApi.list({ scope: 'project', projectId, limit: 100 }),
        ),
      ]);

      const next: DocumentGroup[] = [];
      const personal = results[0];
      if (personal?.status === 'fulfilled' && personal.value.items.length > 0) {
        next.push({ key: 'personal', label: 'My documents', documents: personal.value.items });
      }
      projectIds.forEach((projectId, index) => {
        const result = results[index + 1];
        if (result?.status === 'fulfilled' && result.value.items.length > 0) {
          const name =
            projects.items.find((project) => project.id === projectId)?.name ?? 'Project';
          next.push({ key: projectId, label: name, documents: result.value.items });
        }
      });
      groups = next;
      loadedOnce = true;
      if (next.length === 0) error = 'You do not have any readable documents to share.';
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load documents.';
    } finally {
      loading = false;
    }
  }

  function isSelected(document: DocumentDto): boolean {
    return selectedIds.includes(document.id);
  }
</script>

<Dialog
  bind:open
  title="Share a document"
  description="The recipient reads a copy through this DM. The original document and its visibility stay unchanged."
>
  <div class="space-y-3">
    <Input label="Search documents" bind:value={search} placeholder="Search by name" />
    <p class="text-xs text-text-muted">
      {remaining}
      {remaining === 1 ? 'attachment' : 'attachments'} left for this message.
    </p>

    {#if loading}
      <p aria-busy="true" class="text-sm text-text-muted">Loading documents…</p>
    {:else if error && groups.length === 0}
      <p role="alert" class="text-sm text-danger">{error}</p>
    {:else if filtered.length === 0}
      <p class="text-sm text-text-muted">No documents match your search.</p>
    {:else}
      <div class="max-h-96 space-y-3 overflow-y-auto">
        {#each filtered as group (group.key)}
          <section aria-labelledby={`share-${group.key}`}>
            <h3 id={`share-${group.key}`} class="text-xs font-semibold text-text-muted uppercase">
              {group.label}
            </h3>
            <ul class="mt-1 list-none space-y-1 p-0">
              {#each group.documents as document (document.id)}
                {@const selected = isSelected(document)}
                <li class="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
                  <FileText size={16} aria-hidden="true" class="shrink-0 text-text-muted" />
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm text-text">{document.name}</p>
                    <p class="text-xs text-text-muted">{formatBytes(document.sizeBytes)}</p>
                  </div>
                  <button
                    type="button"
                    class="min-h-9 rounded-md border border-border px-3 text-sm text-text hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={selected || remaining <= 0}
                    aria-label={selected
                      ? `${document.name} already shared`
                      : `Share ${document.name}`}
                    onclick={() => onselect(document)}
                  >
                    {selected ? 'Added' : 'Share'}
                  </button>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
      </div>
    {/if}
  </div>
</Dialog>
