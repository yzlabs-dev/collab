import type { Priority } from '../constants';
import { isValidDateOnly } from '../schemas/common';
import type { CommandDefinition, CommandParseContext, ParseResult } from './types';

/**
 * `/task` grammar (`docs/REALTIME_CHAT.md` §7):
 *
 *   <title> [<@user:ID>] [due:<YYYY-MM-DD|today|tomorrow|+Nd>] [p:<priority>]
 *
 * Tokens may appear in any order after the first word; everything else is the
 * title. The parser is deterministic and never runs natural-language guessing.
 */
export interface TaskCommandArgs {
  title: string;
  assigneeId: string | null;
  /** Resolved calendar date (`YYYY-MM-DD`) in the invoker's timezone. */
  dueDate: string | null;
  priority: Priority | null;
}

const PRIORITIES: readonly Priority[] = ['urgent', 'high', 'medium', 'low'];
const USER_TOKEN = /^<@user:([0-9A-HJKMNP-TV-Z]{26})>$/;
const RELATIVE_DAYS = /^\+(\d{1,4})d$/;
const ABSOLUTE_DATE = /^\d{4}-\d{2}-\d{2}$/;

const DATE_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

function dateFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = DATE_FORMATTERS.get(timeZone);
  if (cached) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }
  DATE_FORMATTERS.set(timeZone, formatter);
  return formatter;
}

/** The invoker's local calendar day at `now`, as `YYYY-MM-DD`. */
export function localDateOnly(now: number, timeZone: string): string {
  const parts = dateFormatter(timeZone).formatToParts(new Date(now));
  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

/** Adds whole days to a `YYYY-MM-DD` value; date-only math has no DST. */
function addDays(dateOnly: string, days: number): string {
  const [year, month, day] = dateOnly.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day!) + days * 86_400_000).toISOString().slice(0, 10);
}

function fail(message: string): ParseResult<TaskCommandArgs> {
  return { ok: false, message };
}

/**
 * Parses the raw text after `/task`. Relative values (`today`, `tomorrow`,
 * `+Nd`) resolve against the invoker's local date; an invalid timezone falls
 * back to UTC rather than making parsing non-deterministic.
 */
export function parseTaskArgs(
  raw: string,
  context: CommandParseContext = {},
): ParseResult<TaskCommandArgs> {
  const now = context.now ?? Date.now();
  const timeZone = context.timeZone ?? 'UTC';
  const today = localDateOnly(now, timeZone);

  const titleParts: string[] = [];
  let assigneeId: string | null = null;
  let dueDate: string | null = null;
  let priority: Priority | null = null;

  for (const part of raw.trim().split(/\s+/).filter(Boolean)) {
    if (part.toLowerCase().startsWith('due:')) {
      if (dueDate !== null) return fail('due: may only be specified once.');
      const value = part.slice(4);
      if (value.length === 0) {
        return fail('due: expects a date: YYYY-MM-DD, today, tomorrow or +Nd.');
      }
      if (value === 'today') {
        dueDate = today;
      } else if (value === 'tomorrow') {
        dueDate = addDays(today, 1);
      } else if (RELATIVE_DAYS.test(value)) {
        const days = Number(RELATIVE_DAYS.exec(value)![1]);
        if (days < 1) return fail('due: +Nd expects at least one day.');
        dueDate = addDays(today, days);
      } else if (ABSOLUTE_DATE.test(value) && isValidDateOnly(value)) {
        dueDate = value;
      } else {
        return fail('due: expects a valid date: YYYY-MM-DD, today, tomorrow or +Nd.');
      }
      continue;
    }

    if (part.toLowerCase().startsWith('p:')) {
      if (priority !== null) return fail('p: may only be specified once.');
      const value = part.slice(2);
      if (!(PRIORITIES as readonly string[]).includes(value)) {
        return fail('p: expects urgent, high, medium or low.');
      }
      priority = value as Priority;
      continue;
    }

    if (part.startsWith('<@')) {
      if (USER_TOKEN.test(part)) {
        if (assigneeId !== null) return fail('Mention at most one assignee.');
        assigneeId = USER_TOKEN.exec(part)![1]!;
        continue;
      }
      if (part.startsWith('<@user:')) {
        return fail('The assignee mention is malformed. Use <@user:ID>.');
      }
      return fail('Only a user mention can be the assignee. Use <@user:ID>.');
    }

    titleParts.push(part);
  }

  const title = titleParts.join(' ').trim();
  if (title.length === 0) return fail('Add a task title before the options.');
  if (title.length > 500) return fail('The task title cannot exceed 500 characters.');

  return { ok: true, args: { title, assigneeId, dueDate, priority } };
}

export const taskCommand: CommandDefinition<TaskCommandArgs> = {
  name: 'task',
  description: 'Create a task in the project, or a private personal task elsewhere.',
  usage: '/task <title> [<@user:ID>] [due:<YYYY-MM-DD|today|tomorrow|+Nd>] [p:<priority>]',
  examples: [
    '/task Fix login bug due:tomorrow p:high',
    '/task Prepare invoice <@user:01H...> due:2026-12-24',
    '/task Read the spec due:+2d',
  ],
  availableIn: ['project', 'workspace', 'dm', 'side'],
  parseArgs(raw, context) {
    return parseTaskArgs(raw, context);
  },
  preview(args) {
    const assignee = args.assigneeId ? ', assigned to the mentioned member' : '';
    const due = args.dueDate ? ` due ${args.dueDate}` : '';
    return `${args.priority ?? 'medium'} priority task “${args.title}”${due}${assignee}.`;
  },
};
