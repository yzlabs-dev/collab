<!--
  CalendarEventChip: a real event (solid) in month, week and agenda views.
  Cancelled events are struck through and carry a text label so colour is not
  the only signal. Keyboard: native button.
-->
<script lang="ts">
  import type { CalendarEventDto } from '@collab/shared';
  import { cx } from '$lib/utils/classes';
  import { eventAccessibleSuffix, eventTimeLabel, eventTimezoneLabel } from './labels';
  import { formatTimeInZone } from './time';

  export interface EventChipProps {
    event: CalendarEventDto;
    viewerTimezone: string;
    variant?: 'month' | 'week' | 'agenda';
    onevent: (id: string) => void;
    class?: string;
    style?: string;
  }

  let {
    event,
    viewerTimezone,
    variant = 'month',
    onevent,
    class: className = '',
    style,
  }: EventChipProps = $props();

  const cancelled = $derived(event.status === 'cancelled');
  const time = $derived(
    event.allDay ? 'All day' : formatTimeInZone(event.startsAt, viewerTimezone),
  );
  const title = $derived(`${eventTimeLabel(event, viewerTimezone)} — ${eventTimezoneLabel(event)}`);
</script>

{#if variant === 'week'}
  <button
    type="button"
    onclick={() => onevent(event.id)}
    {title}
    {style}
    class={cx(
      'block w-full overflow-hidden rounded-sm px-1.5 py-1 text-left text-xs leading-tight',
      cancelled
        ? 'border border-dashed border-border-strong bg-surface text-text-muted'
        : 'border-l-2 border-accent bg-accent-soft text-accent-fg hover:bg-accent-soft/80',
      className,
    )}
  >
    <span class="block truncate font-medium">{time}</span>
    <span class={cx('block truncate', cancelled && 'line-through')}>{event.title}</span>
    {#if cancelled}
      <span class="block text-[0.65rem] font-semibold">Cancelled</span>
    {/if}
    <span class="sr-only">, {eventAccessibleSuffix(event, viewerTimezone)}</span>
  </button>
{:else if variant === 'agenda'}
  <button
    type="button"
    onclick={() => onevent(event.id)}
    {title}
    class={cx(
      'flex w-full min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-3 py-2 text-left text-sm',
      cancelled
        ? 'border border-dashed border-border-strong bg-surface text-text-muted'
        : 'border-l-2 border-accent bg-accent-soft text-accent-fg hover:bg-accent-soft/80',
      className,
    )}
  >
    <span class="shrink-0 font-mono text-xs tabular-nums">{time}</span>
    <span class={cx('min-w-0 flex-1 truncate font-medium', cancelled && 'line-through')}>
      {event.title}
    </span>
    {#if event.location}
      <span class="shrink-0 text-xs opacity-80">{event.location}</span>
    {/if}
    {#if cancelled}
      <span class="shrink-0 text-xs font-semibold">Cancelled</span>
    {/if}
    <span class="sr-only">, {eventAccessibleSuffix(event, viewerTimezone)}</span>
  </button>
{:else}
  <button
    type="button"
    onclick={() => onevent(event.id)}
    {title}
    class={cx(
      'flex w-full items-center gap-1 truncate rounded-sm px-1 py-0.5 text-left text-[0.7rem] leading-tight',
      cancelled
        ? 'border border-dashed border-border-strong bg-surface text-text-muted'
        : 'border-l-2 border-accent bg-accent-soft text-accent-fg hover:bg-accent-soft/80',
      className,
    )}
  >
    <span class="shrink-0 font-medium">{time}</span>
    <span class={cx('min-w-0 truncate', cancelled && 'line-through')}>{event.title}</span>
    {#if cancelled}
      <span class="shrink-0 font-semibold">Cancelled</span>
    {/if}
    <span class="sr-only">, {eventAccessibleSuffix(event, viewerTimezone)}</span>
  </button>
{/if}
