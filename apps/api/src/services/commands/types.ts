import type { CommandDefinition, CommandResult } from '@collab/shared';
import type { Database } from '../../db/client';
import type { ChannelRow } from '../../db/schema';
import type { Env } from '../../env';

/** The signed-in invoker, including the timezone used to resolve due dates. */
export interface CommandActor {
  id: string;
  role: 'admin' | 'member';
  timezone: string;
}

/** Everything a command handler needs; nothing comes from the client unparsed. */
export interface CommandContext {
  env: Env;
  db: Database;
  actor: CommandActor;
  channel: ChannelRow;
  command: CommandDefinition<unknown>;
  clientMsgId: string;
  executionCtx: unknown;
  now: number;
  timeZone: string;
}

export type CommandHandler = (context: CommandContext, args: unknown) => Promise<CommandResult>;

/**
 * Types the parsed args of one command without widening the handler map.
 * Handlers run only after their own definition's `parseArgs` succeeded.
 */
export function defineCommandHandler<A>(
  handler: (context: CommandContext, args: A) => Promise<CommandResult>,
): CommandHandler {
  return (context, args) => handler(context, args as A);
}

export interface CommandExecutionOptions {
  /** REST enforces the bucket in middleware; the WS path lets the service do it. */
  skipRateLimit?: boolean;
  /** Forwarded to task creation so activity/queue work can be scheduled. */
  executionCtx?: unknown;
}

export type CommandExecutor = (
  env: Env,
  actor: CommandActor,
  channelId: string,
  name: string,
  rawArgs: string,
  clientMsgId: string,
  options?: CommandExecutionOptions,
) => Promise<CommandResult>;
