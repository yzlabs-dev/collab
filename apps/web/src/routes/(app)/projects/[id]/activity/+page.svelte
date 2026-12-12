<script lang="ts">
  import ActivityFeed from '$lib/features/activity/ActivityFeed.svelte';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import type { ProjectDto } from '@collab/shared';
  import { getContext } from 'svelte';

  const { project } = getContext<{
    project: ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);

  const projectId = $derived(project?.id ?? '');
</script>

{#if projectId}
  <ActivityFeed
    scope="project"
    {projectId}
    limit={20}
    emptyTitle="No activity yet"
    emptyDescription="Project updates will appear here as work happens."
  />
{/if}
