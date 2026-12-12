import {
  AppError,
  commands as sharedCommands,
  findCommand,
  isAppError,
  type ChannelKind,
  type CommandDefinition,
  type CommandResult,
} from '@collab/shared';
import { and, eq } from 'drizzle-orm';
import { createDb } from '../../db/client';
import { messages as messagesTable, projects, users } from '../../db/schema';
import type { Env } from '../../env';
import { consumeRateLimit, rateLimitPresets } from '../../middleware/rateLimit';
import { loadReadableChannel, toMessageDto } from '../messages';
import { loadPoll } from '../polls';
import { pollHandler } from './poll';
import { remindHandler } from './remind';
import { taskHandler } from './task';
import type {
  CommandActor,
  CommandContext,
  CommandExecutionOptions,
  CommandExecutor,
  CommandHandler,
} from './types';

export type {
  CommandActor,
  CommandContext,
  CommandExecutionOptions,
  CommandExecutor,
  CommandHandler,
} from './types';
export { defineCommandHandler } from './types';

/**
 * Handler map for the shared command registry (`docs/REALTIME_CHAT.md` §7).
 * Adding a command is one handler here plus one line in the shared registry.
 */
export const commandHandlers: Record<string, CommandHandler> = {
  task: taskHandler,
  poll: pollHandler,
  remind: remindHandler,
};

function availableUsage(
  definitions: readonly CommandDefinition<unknown>[],
  channelKind: ChannelKind,
): string {
  return definitions
    .filter((definition) => definition.availableIn.includes(channelKind))
    .map((definition) => definition.usage)
    .join('\n');
}

/** Loads the role and timezone the WS path does not have in a request context. */
export async function loadCommandActor(env: Env, actorId: string): Promise<CommandActor> {
  const row = await createDb(env.DB)
    .select({ role: users.role, timezone: users.timezone })
    .from(users)
    .where(eq(users.id, actorId))
    .get();
  if (!row) throw new AppError('not_found');
  return { id: actorId, role: row.role, timezone: row.timezone };
}

/**
 * Builds an executor over a definition list and handler map. The defaults are
 * the production registries; tests inject a dummy command to prove that adding
 * one requires only a definition file, a handler and one registry line.
 */
export function createCommandExecutor(
  definitions: readonly CommandDefinition<unknown>[] = sharedCommands,
  handlers: Record<string, CommandHandler> = commandHandlers,
): CommandExecutor {
  return async (
    env: Env,
    actor: CommandActor,
    channelId: string,
    name: string,
    rawArgs: string,
    clientMsgId: string,
    options: CommandExecutionOptions = {},
  ): Promise<CommandResult> => {
    const db = createDb(env.DB);
    const channel = await loadReadableChannel(db, actor, channelId);

    if (channel.archivedAt !== null) {
      throw new AppError('conflict', 'This channel is archived');
    }
    if (channel.projectId) {
      const project = await db
        .select({ status: projects.status })
        .from(projects)
        .where(eq(projects.id, channel.projectId))
        .get();
      if (!project) throw new AppError('not_found');
      if (project.status === 'archived') throw new AppError('project_archived');
    }

    // Retrying a command with the same clientMsgId must not create a second
    // task. This matches the `ChannelDO` duplicate rule as well, so a reused
    // id can never create a task and then fail to post its system message.
    const existing = await db
      .select()
      .from(messagesTable)
      .where(
        and(
          eq(messagesTable.channelId, channelId),
          eq(messagesTable.authorId, actor.id),
          eq(messagesTable.clientMsgId, clientMsgId),
        ),
      )
      .get();
    if (existing) {
      return {
        kind: 'message',
        message: toMessageDto(
          existing,
          [],
          [],
          existing.kind === 'poll' ? await loadPoll(db, existing.id, actor.id) : null,
        ),
      };
    }

    const definition = findCommand(name, definitions);
    if (!definition) {
      return {
        kind: 'ephemeral',
        text: `Unknown command /${name}.\n${availableUsage(definitions, channel.kind)}`,
      };
    }
    if (!definition.availableIn.includes(channel.kind)) {
      return {
        kind: 'ephemeral',
        text: `/${name} is not available in this conversation.\nUsage: ${definition.usage}`,
      };
    }

    if (!options.skipRateLimit) {
      const decision = await consumeRateLimit(
        env.KV,
        rateLimitPresets.messages,
        `user:${actor.id}`,
      );
      if (!decision.allowed) {
        throw new AppError('rate_limited', 'Too many messages', {
          retryAfter: decision.retryAfter,
        });
      }
    }

    const now = Date.now();
    const parsed = definition.parseArgs(rawArgs, { now, timeZone: actor.timezone });
    if (!parsed.ok) {
      return {
        kind: 'ephemeral',
        text: `${parsed.message}\nUsage: ${definition.usage}`,
      };
    }

    const handler = handlers[name];
    if (!handler) {
      return {
        kind: 'ephemeral',
        text: `/${name} is not available right now.`,
      };
    }

    const context: CommandContext = {
      env,
      db,
      actor,
      channel,
      command: definition,
      clientMsgId,
      executionCtx: options.executionCtx,
      now,
      timeZone: actor.timezone,
    };

    try {
      return await handler(context, parsed.args);
    } catch (error) {
      if (isAppError(error) && error.code === 'validation_failed') {
        return {
          kind: 'ephemeral',
          text: `${error.message}\nUsage: ${definition.usage}`,
        };
      }
      throw error;
    }
  };
}

/** Production executor: the shared registry plus the handler map above. */
export const executeCommand = createCommandExecutor();
