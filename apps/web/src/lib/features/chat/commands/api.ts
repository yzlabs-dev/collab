import { CommandResultSchema, type CommandResult } from '@collab/shared';
import { apiJson } from '$lib/api/json';

const base = '/api/v1';

/** Runs a command through REST; the server re-parses and validates everything. */
export async function runCommand(
  channelId: string,
  name: string,
  rawArgs: string,
  clientMsgId: string,
): Promise<CommandResult> {
  const result = await apiJson<unknown>(
    `${base}/channels/${channelId}/commands/${encodeURIComponent(name)}`,
    {
      method: 'POST',
      body: JSON.stringify({ rawArgs, clientMsgId }),
    },
  );
  return CommandResultSchema.parse(result);
}
