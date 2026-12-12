/**
 * Timezone-aware calendar arithmetic.
 *
 * The API stores UTC milliseconds; the calendar displays them in the viewer's
 * IANA timezone. All Date construction that maps wall-clock input to an instant
 * goes through `localToUtc`, which follows the same two-pass DST strategy as the
 * API so client and server agree on a time.
 */

export type CalendarViewMode = 'month' | 'week' | 'agenda';

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface VisibleRange {
  startKey: string;
  endKey: string;
  from: number;
  to: number;
}

export interface DaySegment {
  id: string;
  startMin: number;
  endMin: number;
}

export interface PositionedSegment extends DaySegment {
  column: number;
  columns: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${timeZone}|${JSON.stringify(options)}`;
  let value = formatters.get(key);
  if (!value) {
    value = new Intl.DateTimeFormat(undefined, { ...options, timeZone });
    formatters.set(key, value);
  }
  return value;
}

/** Wall-clock parts of `ms` in `timeZone`. */
export function zonedParts(ms: number, timeZone: string): ZonedParts {
  const parts = formatter(timeZone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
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

/** Offset of `timeZone` from UTC at `ms`, in milliseconds. */
function offsetAt(ms: number, timeZone: string): number {
  const parts = zonedParts(ms, timeZone);
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    ms % 1000,
  );
  return localAsUtc - ms;
}

/** UTC milliseconds of a wall-clock time in `timeZone`. */
export function localToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timeZone: string,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const first = guess - offsetAt(guess, timeZone);
  return guess - offsetAt(first, timeZone);
}

export function dateKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseDateKey(key: string): { year: number; month: number; day: number } {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);
  return { year, month, day };
}

/** Adds whole calendar days to a `YYYY-MM-DD` key. */
export function addDaysToKey(key: string, days: number): string {
  const { year, month, day } = parseDateKey(key);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return dateKey(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
}

/** Monday = 0 … Sunday = 6. */
export function weekdayIndex(key: string): number {
  const { year, month, day } = parseDateKey(key);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

export function startOfWeekKey(key: string): string {
  return addDaysToKey(key, -weekdayIndex(key));
}

export function endOfWeekKey(key: string): string {
  return addDaysToKey(startOfWeekKey(key), 6);
}

export function startOfMonthKey(key: string): string {
  const { year, month } = parseDateKey(key);
  return dateKey(year, month, 1);
}

export function endOfMonthKey(key: string): string {
  const { year, month } = parseDateKey(key);
  const value = new Date(Date.UTC(year, month, 0));
  return dateKey(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
}

/** Shifts a date key by whole months, clamping to the target month's length. */
export function shiftMonthKey(key: string, months: number): string {
  const { year, month, day } = parseDateKey(key);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return dateKey(target.getUTCFullYear(), target.getUTCMonth() + 1, Math.min(day, lastDay));
}

/** Six-row month matrix (weeks start Monday), including adjacent-month days. */
export function monthMatrix(anchorKey: string): string[][] {
  const first = startOfMonthKey(anchorKey);
  const start = startOfWeekKey(first);
  const weeks: string[][] = [];
  for (let week = 0; week < 6; week += 1) {
    weeks.push(Array.from({ length: 7 }, (_, day) => addDaysToKey(start, week * 7 + day)));
  }
  return weeks;
}

/** Every date key from `startKey` to `endKey`, inclusive. */
export function eachDateKey(startKey: string, endKey: string, limit = 400): string[] {
  const keys: string[] = [];
  let current = startKey;
  while (current <= endKey && keys.length < limit) {
    keys.push(current);
    current = addDaysToKey(current, 1);
  }
  return keys;
}

export function startOfZonedDay(key: string, timeZone: string): number {
  const { year, month, day } = parseDateKey(key);
  return localToUtc(year, month, day, 0, 0, 0, 0, timeZone);
}

/** Last millisecond of the local day (23 or 25 hours on DST days). */
export function endOfZonedDay(key: string, timeZone: string): number {
  return startOfZonedDay(addDaysToKey(key, 1), timeZone) - 1;
}

/** UTC milliseconds for a wall-clock minute offset from local midnight. */
export function localMinutesToUtc(key: string, minutes: number, timeZone: string): number {
  const { year, month, day } = parseDateKey(key);
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return localToUtc(year, month, day, hour, minute, 0, 0, timeZone);
}

/** Local `YYYY-MM-DD` key of an instant. */
export function zonedDateKey(ms: number, timeZone: string): string {
  const parts = zonedParts(ms, timeZone);
  return dateKey(parts.year, parts.month, parts.day);
}

export function todayKey(timeZone: string): string {
  return zonedDateKey(Date.now(), timeZone);
}

export function minutesOfLocalDay(ms: number, timeZone: string): number {
  const parts = zonedParts(ms, timeZone);
  return parts.hour * 60 + parts.minute;
}

/** 09:15 or 18:05, in the supplied zone. */
export function formatTimeInZone(ms: number, timeZone: string): string {
  return formatter(timeZone, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ms));
}

export interface DateFormatOptions {
  weekday?: 'short' | 'long';
  month?: 'short' | 'long';
  day?: 'numeric';
  year?: 'numeric';
}

/** Formats an instant in the supplied zone. */
export function formatDateInZone(
  ms: number,
  timeZone: string,
  options: DateFormatOptions = { month: 'short', day: 'numeric' },
): string {
  return formatter(timeZone, {
    ...(options.weekday ? { weekday: options.weekday } : {}),
    ...(options.month ? { month: options.month } : {}),
    ...(options.day ? { day: options.day } : {}),
    ...(options.year ? { year: options.year } : {}),
  }).format(new Date(ms));
}

/** Formats a date-only key as a local-looking date (no timezone shift). */
export function formatDateKey(key: string, options: DateFormatOptions = {}): string {
  const { year, month, day } = parseDateKey(key);
  return formatter('UTC', {
    ...(options.weekday ? { weekday: options.weekday } : {}),
    ...(options.month ? { month: options.month } : { month: 'short' }),
    ...(options.day ? { day: options.day } : { day: 'numeric' }),
    ...(options.year ? { year: options.year } : {}),
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function monthLabel(key: string): string {
  const { year, month } = parseDateKey(key);
  return formatter('UTC', { month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

export function weekdayLabels(): string[] {
  const monday = new Date(Date.UTC(2026, 0, 5));
  return Array.from({ length: 7 }, (_, index) =>
    formatter('UTC', { weekday: 'short' }).format(new Date(monday.getTime() + index * DAY_MS)),
  );
}

/** Range fetched for the visible window. */
export function visibleRange(
  view: CalendarViewMode,
  anchorKey: string,
  timeZone: string,
): VisibleRange {
  let startKey: string;
  let endKey: string;
  if (view === 'month') {
    const matrix = monthMatrix(anchorKey);
    const firstWeek = matrix[0] ?? [];
    const lastWeek = matrix[matrix.length - 1] ?? [];
    startKey = firstWeek[0] ?? startOfMonthKey(anchorKey);
    endKey = lastWeek[lastWeek.length - 1] ?? endOfMonthKey(anchorKey);
  } else if (view === 'week') {
    startKey = startOfWeekKey(anchorKey);
    endKey = endOfWeekKey(anchorKey);
  } else {
    startKey = startOfMonthKey(anchorKey);
    endKey = endOfMonthKey(anchorKey);
  }
  return {
    startKey,
    endKey,
    from: startOfZonedDay(startKey, timeZone),
    to: endOfZonedDay(endKey, timeZone),
  };
}

export function shiftAnchor(view: CalendarViewMode, anchorKey: string, direction: -1 | 1): string {
  return view === 'week'
    ? addDaysToKey(anchorKey, direction * 7)
    : shiftMonthKey(anchorKey, direction);
}

/** Date keys an event covers, for indexing into a grid. */
export function eventDayKeys(
  event: { allDay: boolean; startsAt: number; endsAt: number; timezone: string },
  viewerTimezone: string,
): string[] {
  const timeZone = event.allDay ? event.timezone : viewerTimezone;
  const startKey = zonedDateKey(event.startsAt, timeZone);
  const endKey = zonedDateKey(event.allDay ? event.endsAt : event.endsAt - 1, timeZone);
  return eachDateKey(startKey, endKey < startKey ? startKey : endKey);
}

/** Minutes from local midnight for a timed event on `dayKey`, clipped to the day. */
export function eventSegmentForDay(
  event: { startsAt: number; endsAt: number },
  dayKey: string,
  viewerTimezone: string,
): { startMin: number; endMin: number } | null {
  const dayStart = startOfZonedDay(dayKey, viewerTimezone);
  const dayEnd = endOfZonedDay(dayKey, viewerTimezone);
  if (event.startsAt > dayEnd || event.endsAt <= dayStart) return null;

  const startKey = zonedDateKey(event.startsAt, viewerTimezone);
  const lastMs = Math.max(event.startsAt, event.endsAt - 1);
  const endKey = zonedDateKey(lastMs, viewerTimezone);
  const startMin = startKey < dayKey ? 0 : minutesOfLocalDay(event.startsAt, viewerTimezone);
  let endMin = endKey > dayKey ? 1440 : minutesOfLocalDay(lastMs, viewerTimezone) + 1;
  if (endMin <= startMin) endMin = Math.min(1440, startMin + 15);
  return { startMin, endMin };
}

/**
 * Assigns side-by-side columns to overlapping segments. Segments that touch
 * end-to-start are not overlapping. The cluster's widest column count is applied
 * to every member so a shared column width stays stable.
 */
export function layoutDayColumns<T extends DaySegment>(
  segments: readonly T[],
): Array<T & { column: number; columns: number }> {
  const sorted = [...segments].sort(
    (left, right) => left.startMin - right.startMin || left.endMin - right.endMin,
  );
  const result: Array<T & { column: number; columns: number }> = [];
  let cluster: T[] = [];
  let clusterEnd = -1;

  function flush(): void {
    if (cluster.length === 0) return;
    const columnEnds: number[] = [];
    const placed = cluster.map((segment) => {
      let column = columnEnds.findIndex((end) => end <= segment.startMin);
      if (column === -1) {
        column = columnEnds.length;
        columnEnds.push(segment.endMin);
      } else {
        columnEnds[column] = segment.endMin;
      }
      return { ...segment, column };
    });
    const columns = Math.max(1, columnEnds.length);
    for (const item of placed) result.push({ ...item, columns });
    cluster = [];
  }

  for (const segment of sorted) {
    if (cluster.length > 0 && segment.startMin >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    cluster.push(segment);
    clusterEnd = Math.max(clusterEnd, segment.endMin);
  }
  flush();
  return result;
}
