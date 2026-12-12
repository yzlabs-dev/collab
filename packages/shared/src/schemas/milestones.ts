import { z } from 'zod';
import { MilestoneStatus } from '../constants';
import { Ulid } from '../ids';
import { DateOnly, UnixMs } from './common';

export const CreateMilestoneInput = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().trim().max(5000).default(''),
  dueDate: DateOnly.nullable().optional(),
});
export type CreateMilestoneInput = z.infer<typeof CreateMilestoneInput>;

export const UpdateMilestoneInput = z
  .object({
    title: z.string().trim().min(1).max(500).optional(),
    description: z.string().trim().max(5000).optional(),
    dueDate: DateOnly.nullable().optional(),
    status: MilestoneStatus.optional(),
  })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), {
    message: 'Provide at least one field',
  });
export type UpdateMilestoneInput = z.infer<typeof UpdateMilestoneInput>;

export const MoveMilestoneInput = z.object({
  afterId: Ulid.nullable(),
});
export type MoveMilestoneInput = z.infer<typeof MoveMilestoneInput>;

export const MilestoneDto = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string(),
  description: z.string(),
  dueDate: z.string().nullable(),
  status: MilestoneStatus,
  completedAt: UnixMs.nullable(),
  position: z.string().min(1),
  createdBy: z.string().min(1),
  createdAt: UnixMs,
  updatedAt: UnixMs,
  percent: z.number().int().min(0).max(100),
  taskCounts: z.object({
    total: z.number().int().nonnegative(),
    done: z.number().int().nonnegative(),
  }),
});
export type MilestoneDto = z.infer<typeof MilestoneDto>;
