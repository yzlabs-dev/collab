import { z } from 'zod';
import { Ulid } from '../ids';

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True when `value` is a `YYYY-MM-DD` string naming a real UTC calendar day. */
export function isValidDateOnly(value: string): boolean {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1] ?? '');
  const month = Number(match[2] ?? '');
  const day = Number(match[3] ?? '');
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** Calendar date only (`YYYY-MM-DD`), with no time or timezone. */
export const DateOnly = z
  .string()
  .regex(DATE_ONLY_PATTERN, 'Expected YYYY-MM-DD')
  .refine(isValidDateOnly, 'Invalid calendar date');
export type DateOnly = z.infer<typeof DateOnly>;

/** UTC Unix timestamp in integer milliseconds. */
export const UnixMs = z.number().int().nonnegative();
export type UnixMs = z.infer<typeof UnixMs>;

/** Email address, trimmed and lowercased. */
export const Email = z.string().trim().toLowerCase().pipe(z.email());
export type Email = z.infer<typeof Email>;

/** Minimal user representation returned in lists and mentions. */
export const UserSummaryDto = z.object({
  id: Ulid,
  name: z.string().min(1),
  avatarUrl: z.url().nullable(),
});
export type UserSummaryDto = z.infer<typeof UserSummaryDto>;
