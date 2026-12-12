<!--
  MonthGrid: six-week month grid with roving day focus.
  Keyboard: arrows move between days, Home/End jump to week edges, Enter/Space
  opens the focused day. Event buttons open details.
-->
<script lang="ts">
  import type { CalendarEventDto, OverlayItemDto } from '@collab/shared';
  import { cx } from '$lib/utils/classes';
  import { tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { Plus } from 'lucide-svelte';
  import CalendarEventChip from './CalendarEventChip.svelte';
  import CalendarOverlayChip from './CalendarOverlayChip.svelte';
  import { eventDayKeys, formatDateKey, monthLabel, weekdayLabels } from './time';

  export interface MonthGridProps {
    matrix: string[][];
    anchorKey: string;
    events: CalendarEventDto[];
    overlays: OverlayItemDto[];
    viewerTimezone: string;
    todayKey: string;
    selectedKey?: string;
    onactivate: (key: string) => void;
    onevent: (id: string) => void;
    onshowagenda: (key: string) => void;
  }

  let {
    matrix,
    anchorKey,
    events,
    overlays,
    viewerTimezone,
    todayKey,
    selectedKey,
    onactivate,
    onevent,
    onshowagenda,
  }: MonthGridProps = $props();

  const weekdays = weekdayLabels();
  let grid: HTMLDivElement;
  let focusedKey = $state('');
  const allKeys = $derived(matrix.flat());
  const monthNumber = $derived(Number(anchorKey.slice(5, 7)));

  const eventsByDay = $derived.by(() => {
    const map = new SvelteMap<string, CalendarEventDto[]>();
    for (const event of events) {
      for (const key of eventDayKeys(event, viewerTimezone)) {
        const list = map.get(key);
        if (list) list.push(event);
        else map.set(key, [event]);
      }
    }
    for (const list of map.values()) {
      list.sort(
        (left, right) =>
          Number(right.allDay) - Number(left.allDay) || left.startsAt - right.startsAt,
      );
    }
    return map;
  });

  const overlaysByDay = $derived.by(() => {
    const map = new SvelteMap<string, OverlayItemDto[]>();
    for (const overlay of overlays) {
      const list = map.get(overlay.date);
      if (list) list.push(overlay);
      else map.set(overlay.date, [overlay]);
    }
    return map;
  });

  $effect(() => {
    if (allKeys.includes(focusedKey)) return;
    focusedKey = allKeys.includes(selectedKey ?? '')
      ? (selectedKey ?? '')
      : allKeys.includes(todayKey)
        ? todayKey
        : (allKeys[0] ?? '');
  });

  async function focusCell(key: string): Promise<void> {
    focusedKey = key;
    await tick();
    grid?.querySelector<HTMLElement>(`[data-date-key="${key}"]`)?.focus();
  }

  function onkeydown(event: KeyboardEvent, key: string): void {
    if (event.target !== event.currentTarget) return;
    const index = allKeys.indexOf(key);
    if (index === -1) return;

    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    if (event.key in moves) {
      event.preventDefault();
      const target =
        allKeys[Math.max(0, Math.min(allKeys.length - 1, index + (moves[event.key] ?? 0)))];
      if (target) void focusCell(target);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      void focusCell(allKeys[Math.floor(index / 7) * 7] ?? key);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      void focusCell(allKeys[Math.floor(index / 7) * 7 + 6] ?? key);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onactivate(key);
    }
  }
</script>

<div
  bind:this={grid}
  role="grid"
  aria-label={`${monthLabel(anchorKey)} calendar`}
  class="overflow-hidden rounded-lg border border-border bg-surface"
>
  <div role="row" class="grid grid-cols-7 border-b border-border bg-surface-raised">
    {#each weekdays as weekday (weekday)}
      <div role="columnheader" class="px-2 py-2 text-xs font-medium text-text-muted">
        {weekday}
      </div>
    {/each}
  </div>
  {#each matrix as week (week[0])}
    <div role="row" class="grid grid-cols-7 border-b border-border last:border-b-0">
      {#each week as key (key)}
        {@const dayEvents = eventsByDay.get(key) ?? []}
        {@const dayOverlays = overlaysByDay.get(key) ?? []}
        {@const eventLimit = dayOverlays.length > 0 ? 2 : 3}
        {@const visibleEvents = dayEvents.slice(0, eventLimit)}
        {@const visibleOverlays = dayOverlays.slice(0, 2)}
        {@const hidden =
          dayEvents.length - visibleEvents.length + dayOverlays.length - visibleOverlays.length}
        <div
          role="gridcell"
          data-date-key={key}
          tabindex={focusedKey === key ? 0 : -1}
          aria-selected={selectedKey === key ? 'true' : undefined}
          aria-current={key === todayKey ? 'date' : undefined}
          onkeydown={(event) => onkeydown(event, key)}
          onfocus={() => (focusedKey = key)}
          class={cx(
            'group relative flex min-h-24 flex-col gap-0.5 border-r border-border p-1 text-left align-top last:border-r-0 focus-visible:z-10',
            Number(key.slice(5, 7)) !== monthNumber && 'bg-bg/40 text-text-muted',
            selectedKey === key && 'bg-surface-raised',
          )}
        >
          <span class="sr-only">
            {formatDateKey(key, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}{key === todayKey ? ', today' : ''}, {dayEvents.length}
            {dayEvents.length === 1 ? 'event' : 'events'}
          </span>
          <div class="flex items-center justify-between">
            <span
              class={cx(
                'grid size-6 place-items-center rounded-full text-xs tabular-nums',
                key === todayKey && 'bg-accent font-semibold text-accent-text',
              )}
            >
              {Number(key.slice(8, 10))}
            </span>
            <button
              type="button"
              tabindex="-1"
              aria-label={`Add event on ${formatDateKey(key, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}`}
              onclick={() => onactivate(key)}
              class="grid size-6 place-items-center rounded-sm text-text-muted opacity-0 hover:bg-surface-raised hover:text-text focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
            >
              <Plus size={13} aria-hidden="true" />
            </button>
          </div>
          {#each visibleEvents as event (event.id)}
            <CalendarEventChip {event} {viewerTimezone} variant="month" {onevent} />
          {/each}
          {#each visibleOverlays as overlay (`${overlay.kind}-${overlay.id}`)}
            <CalendarOverlayChip {overlay} compact />
          {/each}
          {#if hidden > 0}
            <button
              type="button"
              onclick={() => onshowagenda(key)}
              class="rounded-sm px-1 text-left text-[0.7rem] text-text-muted hover:text-text focus-visible:outline"
            >
              +{hidden} more on {formatDateKey(key, { month: 'short', day: 'numeric' })}
            </button>
          {/if}
        </div>
      {/each}
    </div>
  {/each}
</div>
