import type { CalendarEventDto, OverlayItemDto } from '@collab/shared';
import { formatDateInZone, formatDateKey, formatTimeInZone, zonedDateKey } from './time';

export function eventTimeLabel(event: CalendarEventDto, viewerTimezone: string): string {
  if (event.allDay) {
    const start = zonedDateKey(event.startsAt, event.timezone);
    const end = zonedDateKey(event.endsAt, event.timezone);
    const startLabel = formatDateKey(start, { weekday: 'short', month: 'short', day: 'numeric' });
    if (start === end) return `All day · ${startLabel}`;
    return `All day · ${startLabel} – ${formatDateKey(end, { month: 'short', day: 'numeric' })}`;
  }

  const startDay = zonedDateKey(event.startsAt, viewerTimezone);
  const endDay = zonedDateKey(event.endsAt, viewerTimezone);
  const startDate = formatDateInZone(event.startsAt, viewerTimezone, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const startTime = formatTimeInZone(event.startsAt, viewerTimezone);
  const endTime = formatTimeInZone(event.endsAt, viewerTimezone);
  if (startDay === endDay) return `${startDate} · ${startTime} – ${endTime}`;
  return `${startDate} · ${startTime} – ${formatDateInZone(event.endsAt, viewerTimezone, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })} · ${endTime}`;
}

/**
 * Text appended to a chip for screen readers. The visible time and title stay
 * in the button content, so this adds the local date, end time and timezone
 * without replacing the visible label.
 */
export function eventAccessibleSuffix(event: CalendarEventDto, viewerTimezone: string): string {
  const date = event.allDay
    ? formatDateKey(zonedDateKey(event.startsAt, event.timezone), {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })
    : formatDateInZone(event.startsAt, viewerTimezone, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
  const end = event.allDay ? '' : `, ends ${formatTimeInZone(event.endsAt, viewerTimezone)}`;
  const cancelled = event.status === 'cancelled' ? ', Cancelled' : '';
  return `${date}${end}, ${eventTimezoneLabel(event)}${cancelled}`;
}

/** The event's own timezone, with the short name at its start instant. */
export function eventTimezoneLabel(event: CalendarEventDto): string {
  try {
    const offset = new Intl.DateTimeFormat(undefined, {
      timeZone: event.timezone,
      timeZoneName: 'short',
    })
      .formatToParts(new Date(event.startsAt))
      .find((part) => part.type === 'timeZoneName')?.value;
    return offset ? `${event.timezone} (${offset})` : event.timezone;
  } catch {
    return event.timezone;
  }
}

export function overlayKindLabel(overlay: OverlayItemDto): string {
  return overlay.kind === 'milestone' ? 'Milestone due' : 'Task due';
}

export function reminderLabel(offsetMinutes: number): string {
  if (offsetMinutes === 0) return 'At start';
  if (offsetMinutes % 1440 === 0) {
    const days = offsetMinutes / 1440;
    return `${days} ${days === 1 ? 'day' : 'days'} before`;
  }
  if (offsetMinutes % 60 === 0) {
    const hours = offsetMinutes / 60;
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} before`;
  }
  return `${offsetMinutes} min before`;
}

export function responseLabel(response: 'pending' | 'accepted' | 'declined'): string {
  if (response === 'accepted') return 'Accepted';
  if (response === 'declined') return 'Declined';
  return 'No response';
}
