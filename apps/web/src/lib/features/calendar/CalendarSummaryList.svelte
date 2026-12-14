<!--
  CalendarSummaryList: compact event list for Home and the project overview.
  Links open the event's details on the calendar.
-->
<script lang="ts">
  /* eslint-disable svelte/no-navigation-without-resolve -- calendarHref is resolved by the caller */
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import type { CalendarEventStatus } from '@collab/shared';
  import { CalendarDays } from 'lucide-svelte';
  import { cx } from '$lib/utils/classes';
  import { formatDateInZone, formatTimeInZone } from './time';

  export interface CalendarSummaryItem {
    id: string;
    title: string;
    startsAt: number;
    allDay?: boolean;
    status?: CalendarEventStatus;
  }

  export interface CalendarSummaryListProps {
    events: CalendarSummaryItem[];
    viewerTimezone: string;
    calendarHref: string;
    limit?: number;
    emptyTitle?: string;
    emptyDescription?: string;
  }

  let {
    events,
    viewerTimezone,
    calendarHref,
    limit,
    emptyTitle = 'No upcoming events',
    emptyDescription = 'Calendar events will appear here.',
  }: CalendarSummaryListProps = $props();

  const visible = $derived(limit ? events.slice(0, limit) : events);
</script>

{#if visible.length === 0}
  <EmptyState
    title={emptyTitle}
    description={emptyDescription}
    class="border-0 bg-transparent px-2 py-4"
  >
    {#snippet icon()}<CalendarDays size={24} aria-hidden="true" />{/snippet}
  </EmptyState>
{:else}
  <ul class="list-none divide-y divide-border p-0">
    {#each visible as event (event.id)}
      <li>
        <a
          href={`${calendarHref}?event=${encodeURIComponent(event.id)}`}
          class="flex min-h-11 flex-wrap items-baseline gap-x-2 gap-y-1 py-2 text-sm hover:text-accent-fg"
        >
          <span class="shrink-0 text-xs text-text-muted tabular-nums">
            {formatDateInZone(event.startsAt, viewerTimezone, { month: 'short', day: 'numeric' })}
            ·
            {event.allDay ? 'All day' : formatTimeInZone(event.startsAt, viewerTimezone)}
          </span>
          <span
            class={cx('min-w-0 flex-1 truncate', event.status === 'cancelled' && 'line-through')}
          >
            {event.title}
          </span>
          {#if event.status === 'cancelled'}
            <span class="shrink-0 text-xs font-semibold text-text-muted">Cancelled</span>
          {/if}
        </a>
      </li>
    {/each}
  </ul>
{/if}
