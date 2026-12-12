<!--
  WeekTimeGrid: seven-day time grid with an all-day row.
  Timed events are placed by local time and overlapping events share the day
  width in columns. Keyboard: arrows move between days, Enter opens the day.
-->
<script lang="ts">
  import type { CalendarEventDto, OverlayItemDto } from '@collab/shared';
  import { cx } from '$lib/utils/classes';
  import { Plus } from 'lucide-svelte';
  import { tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import CalendarEventChip from './CalendarEventChip.svelte';
  import CalendarOverlayChip from './CalendarOverlayChip.svelte';
  import { eventDayKeys, eventSegmentForDay, formatDateKey, layoutDayColumns } from './time';

  export interface WeekTimeGridProps {
    days: string[];
    events: CalendarEventDto[];
    overlays: OverlayItemDto[];
    viewerTimezone: string;
    todayKey: string;
    selectedKey?: string;
    onactivate: (key: string) => void;
    onevent: (id: string) => void;
  }

  let {
    days,
    events,
    overlays,
    viewerTimezone,
    todayKey,
    selectedKey,
    onactivate,
    onevent,
  }: WeekTimeGridProps = $props();

  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  let grid: HTMLDivElement;
  let focusedKey = $state('');

  const timedByDay = $derived.by(() => {
    const map = new SvelteMap<
      string,
      Array<
        CalendarEventDto & {
          startMin: number;
          endMin: number;
          column: number;
          columns: number;
        }
      >
    >();
    for (const dayKey of days) {
      const segments = events
        .filter((event) => !event.allDay)
        .map((event) => {
          const segment = eventSegmentForDay(event, dayKey, viewerTimezone);
          return segment
            ? { ...event, id: event.id, startMin: segment.startMin, endMin: segment.endMin }
            : null;
        })
        .filter(
          (
            value,
          ): value is CalendarEventDto & {
            startMin: number;
            endMin: number;
          } => value !== null,
        );
      map.set(dayKey, layoutDayColumns(segments));
    }
    return map;
  });

  const allDayByDay = $derived.by(() => {
    const map = new SvelteMap<string, CalendarEventDto[]>();
    for (const event of events) {
      if (!event.allDay) continue;
      for (const key of eventDayKeys(event, viewerTimezone)) {
        const list = map.get(key);
        if (list) list.push(event);
        else map.set(key, [event]);
      }
    }
    for (const list of map.values()) {
      list.sort((left, right) => left.startsAt - right.startsAt);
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
    if (days.includes(focusedKey)) return;
    focusedKey = days.includes(selectedKey ?? '')
      ? (selectedKey ?? '')
      : days.includes(todayKey)
        ? todayKey
        : (days[0] ?? '');
  });

  async function focusDay(key: string): Promise<void> {
    focusedKey = key;
    await tick();
    grid?.querySelector<HTMLElement>(`[data-week-key="${key}"]`)?.focus();
  }

  function onkeydown(event: KeyboardEvent, key: string): void {
    if (event.target !== event.currentTarget) return;
    const index = days.indexOf(key);
    if (index === -1) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const next =
        days[Math.max(0, Math.min(days.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)))];
      if (next) void focusDay(next);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = days[event.key === 'Home' ? 0 : days.length - 1];
      if (next) void focusDay(next);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onactivate(key);
    }
  }

  function segmentStyle(event: {
    startMin: number;
    endMin: number;
    column: number;
    columns: number;
  }): string {
    const top = (event.startMin / 1440) * 100;
    const height = Math.max(((event.endMin - event.startMin) / 1440) * 100, 1.1);
    const width = 100 / event.columns;
    return `top:${top}%;height:${height}%;left:calc(${event.column * width}% + 2px);width:calc(${width}% - 4px);min-height:1.15rem`;
  }
</script>

<div class="overflow-x-auto rounded-lg border border-border bg-surface">
  <div
    bind:this={grid}
    role="grid"
    aria-label={`Week of ${formatDateKey(days[0] ?? todayKey, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    })}`}
    class="min-w-[48rem]"
  >
    <div
      role="row"
      class="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-border bg-surface-raised"
    >
      <div role="columnheader" class="px-2 py-2 text-xs font-medium text-text-muted">Time</div>
      {#each days as key (key)}
        <div
          role="columnheader"
          class="flex items-center justify-between gap-1 border-l border-border px-2 py-1.5"
        >
          <div class="min-w-0">
            <p class="truncate text-xs font-medium text-text">
              {formatDateKey(key, { weekday: 'short' })}
            </p>
            <p
              class={cx(
                'text-xs tabular-nums',
                key === todayKey ? 'font-semibold text-accent' : 'text-text-muted',
              )}
            >
              {formatDateKey(key, { month: 'short', day: 'numeric' })}
              {#if key === todayKey}<span class="sr-only">, today</span>{/if}
            </p>
          </div>
          <button
            type="button"
            tabindex="-1"
            aria-label={`Add event on ${formatDateKey(key, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}`}
            onclick={() => onactivate(key)}
            class="grid size-6 shrink-0 place-items-center rounded-sm text-text-muted hover:bg-surface hover:text-text"
          >
            <Plus size={13} aria-hidden="true" />
          </button>
        </div>
      {/each}
    </div>

    <div role="row" class="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-border">
      <div role="rowheader" class="px-2 py-2 text-xs text-text-muted">All day</div>
      {#each days as key (key)}
        <div role="gridcell" class="min-h-12 space-y-0.5 border-l border-border p-1">
          <span class="sr-only">
            {formatDateKey(key, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}, all day
          </span>
          {#each allDayByDay.get(key) ?? [] as event (event.id)}
            <CalendarEventChip {event} {viewerTimezone} variant="month" {onevent} />
          {/each}
          {#each overlaysByDay.get(key) ?? [] as overlay (`${overlay.kind}-${overlay.id}`)}
            <CalendarOverlayChip {overlay} compact />
          {/each}
        </div>
      {/each}
    </div>

    <div role="row" class="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
      <div role="rowheader" class="relative h-[72rem]">
        <span class="sr-only">Time</span>
        {#each hours as hour (hour)}
          <span
            class="absolute right-2 -translate-y-1/2 text-[0.65rem] tabular-nums text-text-muted"
            style={`top:${(hour / 24) * 100}%`}
            aria-hidden="true"
          >
            {String(hour).padStart(2, '0')}:00
          </span>
        {/each}
      </div>
      {#each days as key (key)}
        <div
          role="gridcell"
          data-week-key={key}
          tabindex={focusedKey === key ? 0 : -1}
          aria-selected={selectedKey === key ? 'true' : undefined}
          aria-current={key === todayKey ? 'date' : undefined}
          onkeydown={(event) => onkeydown(event, key)}
          onfocus={() => (focusedKey = key)}
          class={cx(
            'relative h-[72rem] border-l border-border focus-visible:z-10',
            key === todayKey && 'bg-accent/5',
          )}
        >
          <span class="sr-only">
            {formatDateKey(key, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}{key === todayKey ? ', today' : ''}, {timedByDay.get(key)?.length ?? 0} timed
            {(timedByDay.get(key)?.length ?? 0) === 1 ? 'event' : 'events'}
          </span>
          {#each hours as hour (hour)}
            <div
              class="pointer-events-none absolute inset-x-0 border-t border-border"
              style={`top:${(hour / 24) * 100}%`}
              aria-hidden="true"
            ></div>
          {/each}
          {#each timedByDay.get(key) ?? [] as event (event.id)}
            <CalendarEventChip
              {event}
              {viewerTimezone}
              variant="week"
              {onevent}
              class="absolute z-10"
              style={segmentStyle(event)}
            />
          {/each}
        </div>
      {/each}
    </div>
  </div>
</div>
