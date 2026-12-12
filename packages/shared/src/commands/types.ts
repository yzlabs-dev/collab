import { z } from 'zod';
import type { ChannelKind } from '../constants';
import { MessageDto } from '../schemas/messages';

/** Values the parser needs to resolve relative dates and hints. */
export interface CommandParseContext {
  /** Unix milliseconds; defaults to `Date.now()`. */
  now?: number;
  /** IANA timezone of the invoker; defaults to `UTC`. */
  timeZone?: string;
}

/**
 * Deterministic parse result. A failed parse never throws: the composer shows
 * `message` inline and the server turns it into an ephemeral result.
 */
export type ParseResult<A> = { ok: true; args: A } | { ok: false; message: string };

/**
 * One slash command. Adding a command is one definition file + one API handler
 * + one line in each registry (`docs/REALTIME_CHAT.md` §7).
 */
export interface CommandDefinition<A = unknown> {
  /** Command name without the leading slash, e.g. `task`. */
  name: string;
  description: string;
  /** Full usage line shown by the palette, inline hint and errors. */
  usage: string;
  examples: readonly string[];
  availableIn: readonly ChannelKind[];
  parseArgs(raw: string, context?: CommandParseContext): ParseResult<A>;
  /** Optional human summary of parsed args, used by the composer preview. */
  preview?(args: A): string;
}

/**
 * Outcome of running a command. `message` posts to the channel (through the
 * `ChannelDO`), `ephemeral` is only visible to the invoker and `none` is used
 * by commands that have no visible result.
 */
export type CommandResult =
  { kind: 'message'; message: MessageDto } | { kind: 'ephemeral'; text: string } | { kind: 'none' };

/** Wire schema for `POST /channels/:id/commands/:name` and the WS ack. */
export const CommandResultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('message'), message: MessageDto }),
  z.object({ kind: z.literal('ephemeral'), text: z.string() }),
  z.object({ kind: z.literal('none') }),
]);
