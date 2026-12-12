<script lang="ts">
  import NoteDocument from '$lib/features/notes/NoteDocument.svelte';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import type { ProjectDto } from '@collab/shared';
  import { page } from '$app/state';
  import { getContext } from 'svelte';

  const { project } = getContext<{
    project: ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);

  const noteId = $derived(page.params.noteId ?? '');
</script>

{#if project && noteId}
  <NoteDocument
    scope="project"
    {noteId}
    projectId={project.id}
    readOnly={project.status === 'archived'}
  />
{/if}
