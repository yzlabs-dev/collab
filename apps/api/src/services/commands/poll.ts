import type { CommandResult, PollCommandArgs } from '@collab/shared';
import { channelStub, unwrapChannelResult } from '../../do/proxy';
import { defineCommandHandler } from './types';

/**
 * `/poll`: creates one `kind = 'poll'` message whose body is the question,
 * plus the poll and its options in the same serialized `ChannelDO` batch.
 */
export const pollHandler = defineCommandHandler<PollCommandArgs>(
  async (context, args): Promise<CommandResult> => {
    const message = unwrapChannelResult(
      await channelStub(context.env, context.channel.id).postMessage(
        context.actor.id,
        { clientMsgId: context.clientMsgId, body: args.question },
        {
          skipRateLimit: true,
          kind: 'poll',
          poll: {
            question: args.question,
            options: args.options,
            multiChoice: args.multiChoice,
            closesAt: args.closesAt,
          },
        },
      ),
    );
    return { kind: 'message', message };
  },
);
