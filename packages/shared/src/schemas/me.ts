import { z } from 'zod';
import { Role } from '../constants';
import { Ulid } from '../ids';
import { UnixMs } from './common';

export const MeUserDto = z.object({
  id: Ulid,
  email: z.string(),
  name: z.string(),
  avatarUrl: z.url().nullable(),
  role: Role,
  timezone: z.string(),
});
export type MeUserDto = z.infer<typeof MeUserDto>;

export const MeDto = z.object({
  user: MeUserDto,
  unreadNotifications: z.number().int().nonnegative(),
  /** Grouped notification preference summary; detailed shape lands with notifications. */
  preferencesSummary: z.record(z.string(), z.unknown()),
});
export type MeDto = z.infer<typeof MeDto>;

export const IANA_TIMEZONE = z.string().refine(
  (value) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  },
  { message: 'Expected an IANA timezone, e.g. Europe/Berlin' },
);

export const UpdateMeInput = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  timezone: IANA_TIMEZONE.optional(),
});
export type UpdateMeInput = z.infer<typeof UpdateMeInput>;

export const SessionDto = z.object({
  id: Ulid,
  userAgent: z.string().nullable(),
  country: z.string().nullable(),
  lastUsedAt: UnixMs,
  createdAt: UnixMs,
  current: z.boolean(),
  deviceLabel: z.string(),
});
export type SessionDto = z.infer<typeof SessionDto>;
