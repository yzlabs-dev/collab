<script lang="ts">
  import NotesShell from '$lib/features/notes/NotesShell.svelte';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import type { ProjectDto } from '@collab/shared';
  import { getContext } from 'svelte';
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();

  const { project } = getContext<{
    project: ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);
</script>

{#if project}
  <NotesShell
    scope="project"
    projectId={project.id}
    title="Notes"
    readOnly={project.status === 'archived'}
  >
    {@render children()}
  </NotesShell>
{/if}
