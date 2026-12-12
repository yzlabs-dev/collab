import { z } from 'zod';
import { Email, UnixMs } from './common';

export const InviteStatus = z.enum(['open', 'accepted', 'expired', 'revoked']);
export type InviteStatus = z.infer<typeof InviteStatus>;

export const CreateInviteInput = z.object({ email: Email });
export type CreateInviteInput = z.infer<typeof CreateInviteInput>;

export const InviteDto = z.object({
  id: z.string().min(1),
  email: z.string(),
  status: InviteStatus,
  invitedBy: z.string(),
  createdAt: UnixMs,
  expiresAt: UnixMs,
  lastSentAt: UnixMs.nullable(),
  sendCount: z.number().int().nonnegative(),
});
export type InviteDto = z.infer<typeof InviteDto>;

/** Public check payload. Invalid tokens respond with `invite_invalid` instead. */
export const InviteCheckDto = z.object({
  valid: z.boolean(),
  maskedEmail: z.string().optional(),
  invitedByName: z.string().optional(),
});
export type InviteCheckDto = z.infer<typeof InviteCheckDto>;
