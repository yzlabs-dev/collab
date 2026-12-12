import { z } from 'zod';
import { Role, UserStatus } from '../constants';
import { UnixMs } from './common';

export const AdminUserDto = z.object({
  id: z.string().min(1),
  email: z.string(),
  name: z.string(),
  role: Role,
  status: UserStatus,
  lastLoginAt: UnixMs.nullable(),
});
export type AdminUserDto = z.infer<typeof AdminUserDto>;

export const AdminUpdateUserInput = z
  .object({
    role: Role.optional(),
    status: UserStatus.optional(),
  })
  .refine((value) => value.role !== undefined || value.status !== undefined, {
    message: 'Provide role or status',
  });
export type AdminUpdateUserInput = z.infer<typeof AdminUpdateUserInput>;
