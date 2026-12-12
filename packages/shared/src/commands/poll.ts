import type { CommandDefinition, CommandParseContext, ParseResult } from './types';

/**
 * `/poll` grammar (`docs/REALTIME_CHAT.md` §7):
 *
 *   "Question" "Option A" "Option B" ["Option C" …] [--multi] [--closes 30m]
 *
 * Positional values must be quoted so flags cannot be mistaken for options.
 * `--closes` accepts minutes, hours or days (`30m`, `2h`, `1d`), at most 14
 * days. The parser never guesses at natural language.
 */
export interface PollCommandArgs {
  question: string;
  options: string[];
  multiChoice: boolean;
  /** Absolute close time; null means the poll stays open until closed. */
  closesAt: number | null;
}

export const POLL_MAX_OPTIONS = 10;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_DURATION_MINUTES = 14 * 24 * 60;

interface Word {
  value: string;
  quoted: boolean;
}

function tokenize(raw: string): ParseResult<Word[]> {
  const words: Word[] = [];
  let index = 0;
  while (index < raw.length) {
    const char = raw[index]!;
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === '"') {
      index += 1;
      let value = '';
      let closed = false;
      while (index < raw.length) {
        const current = raw[index]!;
        if (current === '\\' && index + 1 < raw.length) {
          value += raw[index + 1]!;
          index += 2;
          continue;
        }
        if (current === '"') {
          index += 1;
          closed = true;
          break;
        }
        value += current;
        index += 1;
      }
      if (!closed) return { ok: false, message: 'Close every quoted value with a " mark.' };
      words.push({ value, quoted: true });
      continue;
    }
    let value = '';
    while (index < raw.length && !/\s/.test(raw[index]!)) {
      value += raw[index]!;
      index += 1;
    }
    words.push({ value, quoted: false });
  }
  return { ok: true, args: words };
}

function parseDuration(value: string): number | null {
  const match = /^(\d{1,4})(m|h|d)$/i.exec(value);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount < 1) return null;
  const unit = match[2]!.toLowerCase();
  const minutes = unit === 'm' ? amount : unit === 'h' ? amount * 60 : amount * 24 * 60;
  return minutes <= POLL_MAX_DURATION_MINUTES ? minutes : null;
}

function fail(message: string): ParseResult<PollCommandArgs> {
  return { ok: false, message };
}

export function parsePollArgs(
  raw: string,
  context: CommandParseContext = {},
): ParseResult<PollCommandArgs> {
  const now = context.now ?? Date.now();
  const tokenized = tokenize(raw);
  if (!tokenized.ok) return tokenized;

  const quoted: string[] = [];
  let multiChoice = false;
  let closesInMinutes: number | null = null;

  for (let index = 0; index < tokenized.args.length; index += 1) {
    const word = tokenized.args[index]!;
    if (!word.quoted && word.value.startsWith('--')) {
      const flag = word.value.toLowerCase();
      if (flag === '--multi') {
        if (multiChoice) return fail('--multi may only be specified once.');
        multiChoice = true;
        continue;
      }
      if (flag === '--closes') {
        if (closesInMinutes !== null) return fail('--closes may only be specified once.');
        const value = tokenized.args[index + 1];
        if (!value) return fail('--closes expects a duration like 30m, 2h or 1d.');
        const minutes = parseDuration(value.value);
        if (minutes === null) {
          return fail('--closes expects 30m, 2h or 1d, at most 14 days.');
        }
        closesInMinutes = minutes;
        index += 1;
        continue;
      }
      return fail(`Unknown option ${word.value}.`);
    }
    if (!word.quoted) {
      return fail('Quote the question and every option with " marks.');
    }
    quoted.push(word.value);
  }

  if (quoted.length === 0) return fail('Add a quoted question, then at least two options.');
  const question = quoted[0]!.trim();
  const options = quoted.slice(1).map((option) => option.trim());
  if (question.length === 0) return fail('The question cannot be empty.');
  if (question.length > 500) return fail('The question cannot exceed 500 characters.');
  if (options.length < POLL_MIN_OPTIONS) {
    return fail(`Add at least ${POLL_MIN_OPTIONS} quoted options.`);
  }
  if (options.length > POLL_MAX_OPTIONS) {
    return fail(`A poll can have at most ${POLL_MAX_OPTIONS} options.`);
  }
  if (options.some((option) => option.length === 0)) {
    return fail('Options cannot be empty.');
  }
  if (options.some((option) => option.length > 100)) {
    return fail('An option cannot exceed 100 characters.');
  }
  if (new Set(options.map((option) => option.toLowerCase())).size !== options.length) {
    return fail('Options must be different.');
  }

  return {
    ok: true,
    args: {
      question,
      options,
      multiChoice,
      closesAt: closesInMinutes === null ? null : now + closesInMinutes * 60_000,
    },
  };
}

export const pollCommand: CommandDefinition<PollCommandArgs> = {
  name: 'poll',
  description: 'Create a poll with live, visible voting.',
  usage: '/poll "Question" "Option A" "Option B" [--multi] [--closes 2h]',
  examples: [
    '/poll "Lunch?" "Pizza" "Sushi" "Tacos"',
    '/poll "Release date?" "Friday" "Monday" --multi --closes 1d',
    '/poll "Which design?" "A" "B" --closes 30m',
  ],
  availableIn: ['project', 'workspace', 'dm', 'side'],
  parseArgs(raw, context) {
    return parsePollArgs(raw, context);
  },
  preview(args) {
    const closes = args.closesAt === null ? '' : ' · closes automatically';
    return `Poll “${args.question}” · ${args.options.length} options${
      args.multiChoice ? ' · multi-choice' : ''
    }${closes}.`;
  },
};
