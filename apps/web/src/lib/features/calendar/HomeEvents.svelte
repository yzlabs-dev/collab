<!--
  HomeEvents: fills the Home events slot with today's calendar events.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { session } from '$lib/stores/session.svelte';
  import type { CalendarEventDto } from '@collab/shared';
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';
  import { calendarApi } from './api';
  import CalendarSummaryList from './CalendarSummaryList.svelte';
  import { endOfZonedDay, startOfZonedDay, todayKey } from './time';

  let events = $state<CalendarEventDto[]>([]);
  let loading = $state(true);
  let error = $state('');
  const timezone = $derived(
    session.user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  );

  onMount(() => {
    void load();
  });

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      const day = todayKey(timezone);
      const result = await calendarApi.range({
        from: startOfZonedDay(day, timezone),
        to: endOfZonedDay(day, timezone),
        include: ['events'],
      });
      events = result.events.sort((left, right) => left.startsAt - right.startsAt);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load today’s events.';
    } finally {
      loading = false;
    }
  }
</script>

{#if loading}
  <div role="status" aria-busy="true" aria-label="Loading today’s events">
    <Skeleton class="h-16 w-full" />
  </div>
{:else if error}
  <p role="alert" class="text-sm text-danger">{error}</p>
  <Button variant="secondary" class="mt-2" onclick={() => void load()}>Try again</Button>
{:else}
  <CalendarSummaryList
    {events}
    viewerTimezone={timezone}
    calendarHref={resolve('/(app)/calendar')}
    emptyTitle="No events today"
    emptyDescription="Create an event from the calendar."
  />
{/if}
