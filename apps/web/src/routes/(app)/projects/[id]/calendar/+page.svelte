<script lang="ts">
  import CalendarView from '$lib/features/calendar/CalendarView.svelte';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import type { ProjectDto } from '@collab/shared';
  import { page } from '$app/state';
  import { getContext } from 'svelte';

  const { project } = getContext<{
    project: ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);

  const projectId = $derived(project?.id ?? '');
  const eventId = $derived(page.url.searchParams.get('event'));
</script>

{#if projectId}
  <CalendarView {projectId} heading="Calendar" headingLevel={2} initialEventId={eventId} />
{/if}
