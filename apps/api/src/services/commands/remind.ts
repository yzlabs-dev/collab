import {
  createIdGenerator,
  formatReminderWhen,
  type CommandResult,
  type RemindCommandArgs,
} from '@collab/shared';
import { reminders } from '../../db/schema';
import { defineCommandHandler } from './types';

const ids = createIdGenerator();

/**
 * `/remind me …`: stores a reminder linked to this conversation and confirms
 * with an ephemeral result. Delivery happens through the per-minute cron
 * (`docs/NOTIFICATIONS_AND_EVENTS.md` §7.1).
 */
export const remindHandler = defineCommandHandler<RemindCommandArgs>(
  async (context, args): Promise<CommandResult> => {
    await context.db.insert(reminders).values({
      id: ids.ulid(),
      userId: context.actor.id,
      text: args.text,
      remindAt: args.remindAt,
      status: 'pending',
      sourceChannelId: context.channel.id,
      sourceMessageId: null,
      createdAt: context.now,
      sentAt: null,
      acknowledgedAt: null,
    });
    const when = formatReminderWhen(args.remindAt, context.timeZone, context.now);
    return { kind: 'ephemeral', text: `Reminder set for ${when} — ${args.text}` };
  },
);
