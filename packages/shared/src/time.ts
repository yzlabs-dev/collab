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
