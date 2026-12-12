import { z } from 'zod';
import { Priority, TaskStatus, Visibility } from '../constants';
import { Ulid } from '../ids';
import { DateOnly, UnixMs } from './common';
import { UserSummaryDto } from './common';

export const CreateTaskInput = z.object({
  projectId: Ulid.optional(),
  milestoneId: Ulid.nullable().optional(),
  title: z.string().trim().min(1).max(500),
  description: z.string().trim().max(20_000).default(''),
  status: TaskStatus.default('todo'),
  priority: Priority.default('medium'),
  assigneeId: Ulid.nullable().optional(),
  dueDate: DateOnly.nullable().optional(),
  visibility: Visibility.default('public'),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInput>;

export const UpdateTaskInput = z
  .object({
    version: z.number().int().positive(),
    title: z.string().trim().min(1).max(500).optional(),
    description: z.string().trim().max(20_000).optional(),
    status: TaskStatus.optional(),
    priority: Priority.optional(),
    assigneeId: Ulid.nullable().optional(),
    dueDate: DateOnly.nullable().optional(),
    milestoneId: Ulid.nullable().optional(),
  })
  .refine(
    (value) =>
      Object.entries(value).some(([key, entry]) => key !== 'version' && entry !== undefined),
    { message: 'Provide at least one field besides version' },
  );
export type UpdateTaskInput = z.infer<typeof UpdateTaskInput>;

export const MoveTaskInput = z.object({
  status: TaskStatus,
  afterId: Ulid.nullable(),
});
export type MoveTaskInput = z.infer<typeof MoveTaskInput>;

export const TaskListQuery = z.object({
  scope: z.enum(['personal', 'project']).optional(),
  projectId: Ulid.optional(),
  milestoneId: Ulid.optional(),
  assigneeId: z.union([Ulid, z.literal('me')]).optional(),
  status: z.array(TaskStatus).optional(),
  priority: z.array(Priority).optional(),
  dueBefore: DateOnly.optional(),
  dueAfter: DateOnly.optional(),
  q: z.string().trim().min(1).max(200).optional(),
  cursor: Ulid.optional(),
  limit: z.number().int().min(1).max(200).default(50),
  view: z.enum(['board']).optional(),
});
export type TaskListQuery = z.infer<typeof TaskListQuery>;

export const TaskDto = z.object({
  id: z.string().min(1),
  projectId: z.string().nullable(),
  milestoneId: z.string().nullable(),
  title: z.string(),
  description: z.string(),
  status: TaskStatus,
  priority: Priority,
  assignee: UserSummaryDto.nullable(),
  dueDate: z.string().nullable(),
  position: z.string().min(1),
  visibility: Visibility,
  createdBy: z.string().min(1),
  version: z.number().int().positive(),
  createdAt: UnixMs,
  updatedAt: UnixMs,
  completedAt: UnixMs.nullable(),
  todosCount: z.number().int().nonnegative(),
  commentsCount: z.number().int().nonnegative(),
});
export type TaskDto = z.infer<typeof TaskDto>;

export const TaskListDto = z.object({
  items: z.array(TaskDto),
  nextCursor: z.string().nullable(),
});
export type TaskListDto = z.infer<typeof TaskListDto>;

export const MeProgressDto = z.object({
  overall: z.object({
    total: z.number().int().nonnegative(),
    done: z.number().int().nonnegative(),
    percent: z.number().int().min(0).max(100),
  }),
  projects: z.array(
    z.object({
      projectId: z.string().min(1),
      name: z.string(),
      total: z.number().int().nonnegative(),
      done: z.number().int().nonnegative(),
      percent: z.number().int().min(0).max(100),
    }),
  ),
});
export type MeProgressDto = z.infer<typeof MeProgressDto>;
