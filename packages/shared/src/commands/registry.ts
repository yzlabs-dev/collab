import { taskCommand } from './task';
import type { CommandDefinition } from './types';

/**
 * Every command the client palette and the server know about. Adding a command
 * is one line here (`docs/REALTIME_CHAT.md` §7).
 */
export const commands: readonly CommandDefinition<unknown>[] = [taskCommand];

/** Looks a command up by its bare name (without the leading slash). */
export function findCommand(
  name: string,
  definitions: readonly CommandDefinition<unknown>[] = commands,
): CommandDefinition<unknown> | undefined {
  return definitions.find((command) => command.name === name);
}
