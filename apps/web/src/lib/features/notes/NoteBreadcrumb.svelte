<!--
  NoteBreadcrumb: scope and folder path above the editor. Every segment opens
  that folder in the tree; on mobile only the last two segments stay visible.
-->
<script lang="ts">
  import type { FolderDto } from '@collab/shared';
  import { ChevronRight } from 'lucide-svelte';

  export interface NoteBreadcrumbProps {
    scopeLabel: string;
    folders: FolderDto[];
    folderId: string | null;
    onselect: (folderId: string | null) => void;
  }

  let { scopeLabel, folders, folderId, onselect }: NoteBreadcrumbProps = $props();

  const chain = $derived.by(() => {
    const output: FolderDto[] = [];
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    let current = folderId ? byId.get(folderId) : undefined;
    while (current) {
      output.unshift(current);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return output;
  });
</script>

<nav aria-label="Breadcrumb" class="min-w-0">
  <ol class="flex min-w-0 list-none items-center gap-0.5 p-0 text-sm">
    <li class="min-w-0">
      <button
        type="button"
        class="max-w-40 truncate rounded px-1 py-0.5 text-text-muted hover:bg-surface-hover hover:text-text"
        onclick={() => onselect(null)}
      >
        {scopeLabel}
      </button>
    </li>
    {#each chain as folder, index (folder.id)}
      <li class="shrink-0" aria-hidden="true">
        <ChevronRight size={13} class="text-text-subtle" />
      </li>
      <li class="min-w-0 {index < chain.length - 2 ? 'max-sm:hidden' : ''}">
        <button
          type="button"
          class="max-w-40 truncate rounded px-1 py-0.5 text-text-muted hover:bg-surface-hover hover:text-text"
          onclick={() => onselect(folder.id)}
        >
          {folder.name}
        </button>
      </li>
    {/each}
  </ol>
</nav>
