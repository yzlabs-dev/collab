import { commands, type ChannelKind, type CommandDefinition } from '@collab/shared';

export interface CommandInput {
  /** Bare command name (may be empty while the palette is open right after `/`). */
  name: string;
  rawArgs: string;
  /** True once the user typed a space after the command name. */
  argsStarted: boolean;
}

/** Recognizes `/name` and `/name <args>`; anything else is a normal message. */
export function parseCommandInput(text: string): CommandInput | null {
  if (!text.startsWith('/')) return null;
  const space = text.indexOf(' ');
  if (space === -1) {
    const name = text.slice(1);
    return /^[a-z0-9-]*$/.test(name) ? { name, rawArgs: '', argsStarted: false } : null;
  }
  const name = text.slice(1, space);
  if (!/^[a-z0-9-]+$/.test(name)) return null;
  return { name, rawArgs: text.slice(space + 1), argsStarted: true };
}

/** Commands the server will accept in this channel kind. */
export function commandsForChannel(
  channelKind: ChannelKind,
  definitions: readonly CommandDefinition<unknown>[] = commands,
): CommandDefinition<unknown>[] {
  return definitions.filter((command) => command.availableIn.includes(channelKind));
}

/** Browser timezone for the pre-send validation preview. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function newCommandClientMsgId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `cmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
