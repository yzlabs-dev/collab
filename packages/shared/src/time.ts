import { isValidDateOnly, type DateOnly } from './schemas/common';

/** A millisecond clock. Injectable so tests control time. */
export type Clock = () => number;

/** The real clock. */
export const systemClock: Clock = () => Date.now();

/** Reads the current Unix milliseconds from `clock` (defaults to the system clock). */
export function now(clock: Clock = systemClock): number {
  return clock();
}

export { isValidDateOnly };

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parses a `YYYY-MM-DD` date into the UTC milliseconds of its midnight.
 * Throws `RangeError` for an invalid or impossible date.
 */
export function parseDateOnly(value: string): number {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match || !isValidDateOnly(value)) {
    throw new RangeError(`Invalid date-only value: ${value}`);
  }

  const date = new Date(0);
  date.setUTCFullYear(Number(match[1] ?? ''), Number(match[2] ?? '') - 1, Number(match[3] ?? ''));
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

/** Formats Unix milliseconds as the UTC calendar date (`YYYY-MM-DD`). */
export function formatDateOnly(ms: number): DateOnly {
  if (!Number.isSafeInteger(ms)) {
    throw new RangeError('Timestamp must be an integer number of milliseconds');
  }
  return new Date(ms).toISOString().slice(0, 10);
}

/** Wall-clock fields in one IANA timezone. Month is 1-based. */
export interface ZonedDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const ZONED_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

function zonedFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = ZONED_FORMATTERS.get(timeZone);
  if (cached) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  }
  ZONED_FORMATTERS.set(timeZone, formatter);
  return formatter;
}

/** Wall-clock fields of `ms` in `timeZone`; an unknown timezone falls back to UTC. */
export function zonedParts(ms: number, timeZone: string): ZonedDateTimeParts {
  const parts = zonedFormatter(timeZone).formatToParts(new Date(ms));
  const value = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

/** Milliseconds to add to UTC to get `timeZone` wall time at `ms` (DST-aware). */
export function timeZoneOffsetMs(ms: number, timeZone: string): number {
  const parts = zonedParts(ms, timeZone);
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - ms
  );
}

/** Adds whole calendar days to a `YYYY-MM-DD` value. */
export function addDateOnlyDays(dateOnly: DateOnly, days: number): DateOnly {
  const [year, month, day] = dateOnly.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day!) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Converts a wall-clock date and time in `timeZone` to Unix milliseconds.
 * Throws `RangeError` when the local time does not exist (DST spring-forward).
 * Ambiguous fall-back times resolve to the first occurrence.
 */
export function zonedDateTimeToUtc(
  input: { year: number; month: number; day: number; hour: number; minute: number },
  timeZone: string,
): number {
  const guess = Date.UTC(input.year, input.month - 1, input.day, input.hour, input.minute, 0);
  let candidate = guess;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const next = guess - timeZoneOffsetMs(candidate, timeZone);
    if (next === candidate) break;
    candidate = next;
  }
  const actual = zonedParts(candidate, timeZone);
  if (
    actual.year !== input.year ||
    actual.month !== input.month ||
    actual.day !== input.day ||
    actual.hour !== input.hour ||
    actual.minute !== input.minute
  ) {
    throw new RangeError('That local time does not exist in this timezone');
  }
  return candidate;
}
