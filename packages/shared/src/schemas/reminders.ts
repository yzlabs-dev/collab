import { z } from 'zod';
import { Ulid } from '../ids';
import { UnixMs } from './common';

/** Reminder status from `docs/DATA_MODEL.md` §5. */
export const ReminderStatus = z.enum(['pending', 'sent', 'acknowledged', 'cancelled']);
export type ReminderStatus = z.infer<typeof ReminderStatus>;

/** A personal reminder created through `/remind` or the reminders page. */
export const ReminderDto = z.object({
  id: Ulid,
  text: z.string(),
  remindAt: UnixMs,
  status: ReminderStatus,
  sourceChannelId: z.string().min(1).nullable(),
  sourceMessageId: z.string().min(1).nullable(),
  createdAt: UnixMs,
  sentAt: UnixMs.nullable(),
  acknowledgedAt: UnixMs.nullable(),
});
export type ReminderDto = z.infer<typeof ReminderDto>;

export const ReminderListDto = z.object({
  items: z.array(ReminderDto),
});
export type ReminderListDto = z.infer<typeof ReminderListDto>;

/** `POST /reminders`; `remindAt` must be in the future, at most one year out. */
export const CreateReminderInput = z.object({
  text: z.string().trim().min(1).max(500),
  remindAt: UnixMs,
});
export type CreateReminderInput = z.infer<typeof CreateReminderInput>;
