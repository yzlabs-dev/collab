import { addDateOnlyDays, isValidDateOnly, zonedDateTimeToUtc, zonedParts } from '../time';
import type { CommandDefinition, CommandParseContext, ParseResult } from './types';

/**
 * `/remind` grammar (`docs/REALTIME_CHAT.md` §7):
 *
 *   me in <n><m|h|d|w>
 *   me at HH:MM
 *   me tomorrow [HH:MM]
 *   me on YYYY-MM-DD [HH:MM]
 *
 * Relative wall-clock forms resolve in the invoker's timezone. Past times and
 * anything beyond one year are rejected. Only `me` is supported.
 */
export interface RemindCommandArgs {
  remindAt: number;
  text: string;
}

const MAX_REMIND_AHEAD_MS = 365 * 24 * 60 * 60 * 1000;
const TIME_OF_DAY = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const RELATIVE = /^(\d{1,5})(m|h|d|w)$/i;

function fail(message: string): ParseResult<RemindCommandArgs> {
  return { ok: false, message };
}

function parseTimeOfDay(value: string): { hour: number; minute: number } | null {
  const match = TIME_OF_DAY.exec(value);
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local `HH:MM` for the confirmation text. */
export function formatReminderTime(ms: number, timeZone: string): string {
  const parts = zonedParts(ms, timeZone);
  return `${pad(parts.hour)}:${pad(parts.minute)}`;
}

/**
 * Human confirmation: weekday and time within the coming week, otherwise the
 * calendar date is included so a far-off reminder is unambiguous.
 */
export function formatReminderWhen(ms: number, timeZone: string, now = Date.now()): string {
  const week = 7 * 24 * 60 * 60 * 1000;
  const formatter = new Intl.DateTimeFormat(
    'en-GB',
    ms - now > week
      ? {
          timeZone,
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }
      : { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false },
  );
  return formatter.format(new Date(ms)).replace(',', '');
}

export function parseRemindArgs(
  raw: string,
  context: CommandParseContext = {},
): ParseResult<RemindCommandArgs> {
  const now = context.now ?? Date.now();
  const timeZone = context.timeZone ?? 'UTC';
  const words = raw.trim().split(/\s+/).filter(Boolean);
  const [target, first, second, ...rest] = words;

  if (!target || target.toLowerCase() !== 'me') {
    return fail('Only reminding yourself is supported: /remind me <when> <text>.');
  }
  if (!first) {
    return fail('Add when to remind you, for example: /remind me in 30m Check the deploy.');
  }

  const zonedNow = zonedParts(now, timeZone);
  let remindAt: number;
  let textParts: string[];

  try {
    if (first === 'in') {
      if (!second) return fail('in expects a duration like 30m, 2h, 1d or 1w.');
      if (RELATIVE.test(second)) {
        const match = RELATIVE.exec(second)!;
        const amount = Number(match[1]);
        const unit = match[2]!.toLowerCase();
        if (amount < 1) return fail('The duration must be at least one minute.');
        const minutes =
          unit === 'm'
            ? amount
            : unit === 'h'
              ? amount * 60
              : unit === 'd'
                ? amount * 1440
                : amount * 10080;
        remindAt = now + minutes * 60_000;
        textParts = rest;
      } else {
        // Accept "in 2 h" as people often type the unit separately.
        const joined = second + (rest[0] ?? '');
        if (!RELATIVE.test(joined)) return fail('in expects a duration like 30m, 2h, 1d or 1w.');
        const match = RELATIVE.exec(joined)!;
        const amount = Number(match[1]);
        const unit = match[2]!.toLowerCase();
        if (amount < 1) return fail('The duration must be at least one minute.');
        const minutes =
          unit === 'm'
            ? amount
            : unit === 'h'
              ? amount * 60
              : unit === 'd'
                ? amount * 1440
                : amount * 10080;
        remindAt = now + minutes * 60_000;
        textParts = rest.slice(1);
      }
    } else if (first === 'at') {
      if (!second) return fail('at expects a time like 15:00.');
      const time = parseTimeOfDay(second);
      if (!time) return fail('at expects a 24-hour time like 15:00.');
      const today = `${zonedNow.year}-${pad(zonedNow.month)}-${pad(zonedNow.day)}`;
      let dateOnly = today;
      let candidate = zonedDateTimeToUtc(
        { year: zonedNow.year, month: zonedNow.month, day: zonedNow.day, ...time },
        timeZone,
      );
      if (candidate <= now) {
        dateOnly = addDateOnlyDays(today, 1);
        const [year, month, day] = dateOnly.split('-').map(Number);
        candidate = zonedDateTimeToUtc(
          { year: year!, month: month!, day: day!, ...time },
          timeZone,
        );
      }
      remindAt = candidate;
      // `second` was the time, not text.
      textParts = rest;
    } else if (first === 'tomorrow') {
      let time = { hour: 9, minute: 0 };
      let usedSecond = false;
      if (second) {
        const parsed = parseTimeOfDay(second);
        if (parsed) {
          time = parsed;
          usedSecond = true;
        }
      }
      const tomorrow = addDateOnlyDays(
        `${zonedNow.year}-${pad(zonedNow.month)}-${pad(zonedNow.day)}`,
        1,
      );
      const [year, month, day] = tomorrow.split('-').map(Number);
      remindAt = zonedDateTimeToUtc({ year: year!, month: month!, day: day!, ...time }, timeZone);
      textParts = usedSecond
        ? rest
        : [second, ...rest].filter((part): part is string => Boolean(part));
    } else if (first === 'on') {
      if (!second || !isValidDateOnly(second)) {
        return fail('on expects a calendar date like 2026-12-24.');
      }
      let time = { hour: 9, minute: 0 };
      let usedSecond = false;
      if (rest[0]) {
        const parsed = parseTimeOfDay(rest[0]);
        if (parsed) {
          time = parsed;
          usedSecond = true;
        }
      }
      const [year, month, day] = second.split('-').map(Number);
      remindAt = zonedDateTimeToUtc({ year: year!, month: month!, day: day!, ...time }, timeZone);
      textParts = usedSecond ? rest.slice(1) : rest;
    } else {
      return fail('Use in 30m, at 15:00, tomorrow 9:00 or on YYYY-MM-DD 10:00.');
    }
  } catch (error) {
    if (error instanceof RangeError) {
      return fail('That local time does not exist in your timezone (daylight saving change).');
    }
    throw error;
  }

  if (!Number.isFinite(remindAt)) return fail('Could not resolve that time.');
  if (remindAt <= now) return fail('That time is in the past. Choose a time in the future.');
  if (remindAt - now > MAX_REMIND_AHEAD_MS) {
    return fail('Reminders can be at most one year away.');
  }

  const text = textParts.join(' ').trim();
  if (text.length === 0) return fail('Add what the reminder should say.');
  if (text.length > 500) return fail('The reminder text cannot exceed 500 characters.');

  return { ok: true, args: { remindAt, text } };
}

export const remindCommand: CommandDefinition<RemindCommandArgs> = {
  name: 'remind',
  description: 'Set a reminder for yourself in this conversation.',
  usage: '/remind me <in 30m | at 15:00 | tomorrow 9:00 | on 2026-12-24 10:00> <text>',
  examples: [
    '/remind me in 30m Check the deploy',
    '/remind me at 15:00 Call the client',
    '/remind me tomorrow 9:00 Send the invoice',
    '/remind me on 2026-12-24 10:00 Wrap presents',
  ],
  availableIn: ['project', 'workspace', 'dm', 'side'],
  parseArgs(raw, context) {
    return parseRemindArgs(raw, context);
  },
  preview(args) {
    return `Reminder: “${args.text}”.`;
  },
};
