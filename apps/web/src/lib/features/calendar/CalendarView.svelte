<!--
  CalendarView: month, week and agenda views backed by the range endpoint.
  The agenda is the default on small screens; `?event=<id>` opens details.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { replaceState } from '$app/navigation';
  import { resolve } from '$app/paths';
  import Button from '$lib/components/ui/Button.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { projects } from '$lib/features/projects/store.svelte';
  import { session } from '$lib/stores/session.svelte';
  import type { CalendarEventDto, OverlayItemDto } from '@collab/shared';
  import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-svelte';
  import { onMount } from 'svelte';
  import AgendaList from './AgendaList.svelte';
  import EventDetails from './EventDetails.svelte';
  import EventDialog from './EventDialog.svelte';
  import MonthGrid from './MonthGrid.svelte';
  import WeekTimeGrid from './WeekTimeGrid.svelte';
  import { calendarApi } from './api';
  import {
    eachDateKey,
    endOfWeekKey,
    formatDateKey,
    monthLabel,
    monthMatrix,
    shiftAnchor,
    startOfWeekKey,
    todayKey,
    visibleRange,
    zonedDateKey,
    type CalendarViewMode,
  } from './time';

  export interface CalendarViewProps {
    projectId?: string | null;
    heading?: string;
    headingLevel?: 1 | 2;
    initialEventId?: string | null;
  }

  let {
    projectId = null,
    heading = 'Calendar',
    headingLevel = 1,
    initialEventId = null,
  }: CalendarViewProps = $props();

  const initialTimezone =
    session.user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  let viewerTimezone = $state(initialTimezone);
  let view = $state<CalendarViewMode>('month');
  let anchorKey = $state(todayKey(initialTimezone));
  let selectedKey = $state(todayKey(initialTimezone));
  let projectFilter = $state('');
  let events = $state<CalendarEventDto[]>([]);
  let overlays = $state<OverlayItemDto[]>([]);
  let loading = $state(true);
  let error = $state('');
  let loadedKey = $state('');
  let requestId = 0;

  let detailsOpen = $state(false);
  let detailsWasOpen = false;
  let selectedEvent = $state<CalendarEventDto | null>(null);
  let eventDialogOpen = $state(false);
  let editingEvent = $state<CalendarEventDto | null>(null);
  let formDateKey = $state(todayKey(initialTimezone));
  let lastInitial: string | null = null;

  const effectiveProjectId = $derived(projectId ?? (projectFilter || null));
  const currentTodayKey = $derived(todayKey(viewerTimezone));
  const range = $derived(visibleRange(view, anchorKey, viewerTimezone));
  const monthWeeks = $derived(view === 'month' ? monthMatrix(anchorKey) : []);
  const weekDays = $derived(
    view === 'week' ? eachDateKey(startOfWeekKey(anchorKey), endOfWeekKey(anchorKey)) : [],
  );
  const rangeTitle = $derived.by(() => {
    if (view === 'month' || view === 'agenda') return monthLabel(anchorKey);
    const start = startOfWeekKey(anchorKey);
    const end = endOfWeekKey(anchorKey);
    return `${formatDateKey(start, { month: 'short', day: 'numeric' })} – ${formatDateKey(end, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })}`;
  });

  $effect(() => {
    if (projectId !== null) projectFilter = projectId;
  });

  $effect(() => {
    if (!projectId && !projects.loaded && !projects.loading && !projects.error)
      void projects.load();
  });

  $effect(() => {
    const visible = range;
    const key = `${visible.from}:${visible.to}:${effectiveProjectId ?? 'all'}`;
    if (key === loadedKey) return;
    loadedKey = key;
    void loadRange(visible.from, visible.to, effectiveProjectId);
  });

  $effect(() => {
    const id = initialEventId ?? null;
    if (id === lastInitial) return;
    lastInitial = id;
    if (id) void openEvent(id, false);
  });

  $effect(() => {
    if (detailsOpen) {
      detailsWasOpen = true;
      return;
    }
    if (detailsWasOpen) {
      detailsWasOpen = false;
      selectedEvent = null;
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- current route, only the query changes
      replaceState(page.url.pathname, {});
    }
  });

  onMount(() => {
    const media = window.matchMedia('(max-width: 767px)');
    if (media.matches) view = 'agenda';
  });

  async function loadRange(from: number, to: number, project: string | null): Promise<void> {
    const token = ++requestId;
    loading = true;
    error = '';
    try {
      const result = await calendarApi.range({
        from,
        to,
        projectId: project,
        include: ['events', 'milestones', 'tasks'],
      });
      if (token !== requestId) return;
      events = result.events;
      overlays = result.overlays;
    } catch (cause) {
      if (token !== requestId) return;
      error = cause instanceof Error ? cause.message : 'Could not load the calendar.';
    } finally {
      if (token === requestId) loading = false;
    }
  }

  function retry(): void {
    loadedKey = '';
  }

  function move(direction: -1 | 1): void {
    anchorKey = shiftAnchor(view, anchorKey, direction);
  }

  function goToday(): void {
    anchorKey = todayKey(viewerTimezone);
    selectedKey = anchorKey;
  }

  function changeView(next: CalendarViewMode): void {
    view = next;
  }

  function openCreate(dayKey: string): void {
    editingEvent = null;
    formDateKey = dayKey;
    selectedKey = dayKey;
    eventDialogOpen = true;
  }

  function openEdit(event: CalendarEventDto): void {
    detailsOpen = false;
    editingEvent = event;
    formDateKey = zonedDateKey(event.startsAt, event.allDay ? event.timezone : viewerTimezone);
    eventDialogOpen = true;
  }

  async function openEvent(id: string, updateUrl = true): Promise<void> {
    const known = events.find((event) => event.id === id) ?? null;
    if (known) {
      selectedEvent = known;
      const key = zonedDateKey(known.startsAt, known.allDay ? known.timezone : viewerTimezone);
      anchorKey = key;
      selectedKey = key;
    } else {
      try {
        selectedEvent = await calendarApi.get(id);
        const key = zonedDateKey(
          selectedEvent.startsAt,
          selectedEvent.allDay ? selectedEvent.timezone : viewerTimezone,
        );
        anchorKey = key;
        selectedKey = key;
      } catch (cause) {
        error = cause instanceof Error ? cause.message : 'Could not open that event.';
        return;
      }
    }
    detailsOpen = true;
    if (updateUrl) {
      lastInitial = id;
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- current route, only the query changes
      replaceState(`${page.url.pathname}?event=${encodeURIComponent(id)}`, {});
    }
  }

  function upsertEvent(saved: CalendarEventDto): void {
    events = events.some((event) => event.id === saved.id)
      ? events.map((event) => (event.id === saved.id ? saved : event))
      : [...events, saved];
    if (selectedEvent?.id === saved.id) selectedEvent = saved;
    loadedKey = '';
  }

  function showAgenda(dayKey: string): void {
    anchorKey = dayKey;
    selectedKey = dayKey;
    view = 'agenda';
  }
</script>

<div class="space-y-4">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <svelte:element this={`h${headingLevel}`} class="text-2xl font-semibold">
        {heading}
      </svelte:element>
      <p class="text-sm text-text-muted" aria-live="polite">{rangeTitle}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      {#if !projectId}
        <div class="flex flex-col gap-1">
          <label for="calendar-project-filter" class="sr-only">Calendar</label>
          <select
            id="calendar-project-filter"
            bind:value={projectFilter}
            class="h-9 rounded-md bg-surface px-3 text-sm text-text coarse:h-11"
          >
            <option value="">All calendars</option>
            {#each projects.items.filter((project) => project.status === 'active') as project (project.id)}
              <option value={project.id}>{project.name}</option>
            {/each}
          </select>
        </div>
      {/if}
      <Button onclick={() => openCreate(selectedKey || anchorKey)}>
        <Plus size={16} aria-hidden="true" />
        New event
      </Button>
    </div>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-1">
      <IconButton label="Previous period" onclick={() => move(-1)}>
        <ChevronLeft size={18} aria-hidden="true" />
      </IconButton>
      <IconButton label="Next period" onclick={() => move(1)}>
        <ChevronRight size={18} aria-hidden="true" />
      </IconButton>
      <Button variant="secondary" size="sm" onclick={goToday}>Today</Button>
    </div>
    <div role="group" aria-label="Calendar view" class="flex rounded-md bg-surface p-0.5">
      {#each [{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }, { value: 'agenda', label: 'Agenda' }] as const as item (item.value)}
        <button
          type="button"
          aria-pressed={view === item.value}
          onclick={() => changeView(item.value)}
          class="min-h-9 rounded-sm px-3 text-sm text-text-muted aria-pressed:bg-surface-raised aria-pressed:text-text"
        >
          {item.label}
        </button>
      {/each}
    </div>
  </div>

  <p class="flex items-center gap-2 text-xs text-text-muted">
    <span class="size-1.5 rounded-full bg-accent" aria-hidden="true"></span>
    Events are filled; outlined items are read-only milestone or task due dates.
  </p>

  {#if loading && events.length === 0 && overlays.length === 0}
    <div role="status" aria-busy="true" aria-label="Loading calendar" class="space-y-2">
      <Skeleton class="h-24 w-full" />
      <Skeleton class="h-64 w-full" />
    </div>
  {:else if error}
    <div role="alert" class="space-y-3 rounded-xl bg-danger/10 p-4">
      <p class="text-sm text-danger">{error}</p>
      <Button variant="secondary" onclick={retry}>Try again</Button>
    </div>
  {:else}
    <div aria-busy={loading} class="space-y-3">
      {#if view === 'month'}
        <MonthGrid
          matrix={monthWeeks}
          {anchorKey}
          {events}
          {overlays}
          {viewerTimezone}
          todayKey={currentTodayKey}
          {selectedKey}
          onactivate={openCreate}
          onevent={(id) => void openEvent(id)}
          onshowagenda={showAgenda}
        />
      {:else if view === 'week'}
        <WeekTimeGrid
          days={weekDays}
          {events}
          {overlays}
          {viewerTimezone}
          todayKey={currentTodayKey}
          {selectedKey}
          onactivate={openCreate}
          onevent={(id) => void openEvent(id)}
        />
      {:else}
        <AgendaList
          {events}
          {overlays}
          {viewerTimezone}
          todayKey={currentTodayKey}
          onevent={(id) => void openEvent(id)}
        />
        {#if events.length === 0 && overlays.length === 0}
          <p class="flex items-center gap-2 text-sm text-text-muted">
            <CalendarDays size={16} aria-hidden="true" />
            This month has no events or due dates.
          </p>
        {/if}
      {/if}
    </div>
  {/if}

  {#if projectId}
    <p class="text-xs text-text-muted">
      <a href={resolve('/(app)/calendar')} class="underline-offset-2 hover:underline">
        Open the full calendar
      </a>
    </p>
  {/if}
</div>

{#if selectedEvent}
  <EventDetails
    bind:open={detailsOpen}
    event={selectedEvent}
    {viewerTimezone}
    onedit={openEdit}
    onupdated={upsertEvent}
  />
{/if}

<EventDialog
  bind:open={eventDialogOpen}
  event={editingEvent}
  defaultDateKey={formDateKey}
  {projectId}
  {viewerTimezone}
  onsaved={upsertEvent}
/>
