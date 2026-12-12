import { z } from 'zod';
import { Role } from '../constants';
import { Ulid } from '../ids';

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
