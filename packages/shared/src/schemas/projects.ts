import { z } from 'zod';
import { Ulid } from '../ids';
import { ProjectStatus } from '../constants';
import { UnixMs } from './common';

export const ProjectMemberSummary = z.object({
  id: z.string().min(1),
  name: z.string(),
  avatarUrl: z.string().nullable(),
});
export type ProjectMemberSummary = z.infer<typeof ProjectMemberSummary>;

export const CreateProjectInput = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(''),
  memberIds: z.array(Ulid).max(50).default([]),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInput>;

export const UpdateProjectInput = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).optional(),
  })
  .refine((value) => value.name !== undefined || value.description !== undefined, {
    message: 'Provide name or description',
  });
export type UpdateProjectInput = z.infer<typeof UpdateProjectInput>;

export const ProjectDto = z.object({
  id: z.string().min(1),
  name: z.string(),
  description: z.string(),
  status: ProjectStatus,
  createdBy: z.string().min(1),
  createdAt: UnixMs,
  updatedAt: UnixMs,
  archivedAt: UnixMs.nullable(),
  progress: z.number().int().min(0).max(100),
  members: z.array(ProjectMemberSummary),
});
export type ProjectDto = z.infer<typeof ProjectDto>;

export const ProjectOverviewDto = z.object({
  project: ProjectDto,
  progress: z.number().int().min(0).max(100),
  milestoneCounts: z.object({ total: z.number().int(), completed: z.number().int() }),
  taskCounts: z.object({ total: z.number().int(), done: z.number().int() }),
  memberProgress: z.array(
    z.object({
      userId: z.string(),
      name: z.string(),
      done: z.number().int(),
      total: z.number().int(),
    }),
  ),
  upcomingEvents: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      startsAt: UnixMs,
    }),
  ),
});
export type ProjectOverviewDto = z.infer<typeof ProjectOverviewDto>;
