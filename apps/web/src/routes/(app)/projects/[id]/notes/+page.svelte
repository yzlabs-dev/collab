<script lang="ts">
  import NotesWorkspace from '$lib/features/notes/NotesWorkspace.svelte';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import type { ProjectDto } from '@collab/shared';
  import { getContext } from 'svelte';

  const { project } = getContext<{
    project: ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);
</script>

{#if project}
  <NotesWorkspace scope="project" projectId={project.id} readOnly={project.status === 'archived'} />
{/if}
