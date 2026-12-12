<!--
  AgendaList: the accessible list view. Events are grouped by local day; due
  dates are read-only outlined rows. It is also the default on small screens.
-->
<script lang="ts">
  import type { CalendarEventDto, OverlayItemDto } from '@collab/shared';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import { CalendarDays } from 'lucide-svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { cx } from '$lib/utils/classes';
  import CalendarEventChip from './CalendarEventChip.svelte';
  import CalendarOverlayChip from './CalendarOverlayChip.svelte';
  import { formatDateKey, zonedDateKey } from './time';

  export interface AgendaListProps {
    events: CalendarEventDto[];
    overlays: OverlayItemDto[];
    viewerTimezone: string;
    todayKey: string;
    onevent: (id: string) => void;
  }

  let { events, overlays, viewerTimezone, todayKey, onevent }: AgendaListProps = $props();

  interface Group {
    key: string;
    events: CalendarEventDto[];
    overlays: OverlayItemDto[];
  }

  const groups = $derived.by(() => {
    const map = new SvelteMap<string, Group>();
    const group = (key: string): Group => {
      let value = map.get(key);
      if (!value) {
        value = { key, events: [], overlays: [] };
        map.set(key, value);
      }
      return value;
    };

    for (const event of events) {
      const key = event.allDay
        ? zonedDateKey(event.startsAt, event.timezone)
        : zonedDateKey(event.startsAt, viewerTimezone);
      group(key).events.push(event);
    }
    for (const overlay of overlays) group(overlay.date).overlays.push(overlay);

    return [...map.values()]
      .sort((left, right) => left.key.localeCompare(right.key))
      .map((value) => ({
        ...value,
        events: value.events.sort(
          (left, right) =>
            Number(right.allDay) - Number(left.allDay) || left.startsAt - right.startsAt,
        ),
        overlays: value.overlays.sort((left, right) => left.title.localeCompare(right.title)),
      }));
  });
</script>

{#if groups.length === 0}
  <EmptyState
    title="No events in this period"
    description="Create an event or move to another month."
  >
    {#snippet icon()}<CalendarDays size={28} aria-hidden="true" />{/snippet}
  </EmptyState>
{:else}
  <div class="space-y-4">
    {#each groups as group (group.key)}
      <section
        aria-labelledby={`agenda-${group.key}`}
        class="rounded-lg border border-border bg-surface"
      >
        <h3
          id={`agenda-${group.key}`}
          class={cx(
            'border-b border-border px-4 py-2 text-sm font-semibold',
            group.key === todayKey && 'text-accent',
          )}
        >
          {formatDateKey(group.key, { weekday: 'long', month: 'long', day: 'numeric' })}
          {#if group.key === todayKey}<span class="font-normal text-text-muted">· Today</span>{/if}
        </h3>
        <ul class="list-none space-y-1 p-2">
          {#each group.events as event (event.id)}
            <li>
              <CalendarEventChip {event} {viewerTimezone} variant="agenda" {onevent} />
            </li>
          {/each}
          {#each group.overlays as overlay (`${overlay.kind}-${overlay.id}`)}
            <li class="px-1 py-0.5">
              <CalendarOverlayChip {overlay} />
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
{/if}
