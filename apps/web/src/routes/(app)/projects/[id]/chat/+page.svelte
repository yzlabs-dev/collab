<script lang="ts">
  import ChatWorkspace from '$lib/features/chat/ChatWorkspace.svelte';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import type { ProjectDto } from '@collab/shared';
  import { page } from '$app/state';
  import { getContext } from 'svelte';

  const { project } = getContext<{
    project: ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);

  const selectedId = $derived(page.url.searchParams.get('channel') ?? '');
  const readOnlyReason = $derived(
    project?.status === 'archived'
      ? 'This project is archived. Messaging is disabled until an admin unarchives it.'
      : '',
  );
</script>

{#if project}
  <ChatWorkspace scope="project" projectId={project.id} {selectedId} {readOnlyReason} />
{/if}
