<script lang="ts">
  import CalendarView from '$lib/features/calendar/CalendarView.svelte';
  import { page } from '$app/state';

  const eventId = $derived(page.url.searchParams.get('event'));
</script>

<svelte:head>
  <title>Calendar · collab</title>
</svelte:head>

<CalendarView initialEventId={eventId} />
