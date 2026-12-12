import {
  CreateMilestoneInput,
  MilestoneDto,
  MoveMilestoneInput,
  UpdateMilestoneInput,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import {
  createMilestone,
  deleteMilestone,
  getMilestone,
  listMilestones,
  moveMilestone,
  updateMilestone,
} from '../services/milestones';
import type { RouteRegistrar } from './types';

const MilestoneSchema = z.object(MilestoneDto.shape).openapi('MilestoneDto');
const CreateMilestoneBody = z.object(CreateMilestoneInput.shape).openapi('CreateMilestoneInput');
const UpdateMilestoneBody = z.object(UpdateMilestoneInput.shape).openapi('UpdateMilestoneInput');
const MoveMilestoneBody = z.object(MoveMilestoneInput.shape).openapi('MoveMilestoneInput');
const IdParam = z.object({ id: z.string().min(1) });

const listRoute = createRoute({
  method: 'get',
  path: '/projects/{id}/milestones',
  tags: ['milestones'],
  summary: 'List a project’s milestones with progress',
  request: { params: IdParam },
  responses: {
    200: {
      description: 'Milestones in display order',
      content: { 'application/json': { schema: z.array(MilestoneSchema) } },
    },
  },
});

const createMilestoneRoute = createRoute({
  method: 'post',
  path: '/projects/{id}/milestones',
  tags: ['milestones'],
  summary: 'Create a milestone at the end of the list',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: CreateMilestoneBody } } },
  },
  responses: {
    201: {
      description: 'Created',
      content: { 'application/json': { schema: MilestoneSchema } },
    },
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/milestones/{id}',
  tags: ['milestones'],
  summary: 'Get a milestone',
  request: { params: IdParam },
  responses: {
    200: { description: 'Milestone', content: { 'application/json': { schema: MilestoneSchema } } },
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/milestones/{id}',
  tags: ['milestones'],
  summary: 'Update a milestone; completing stamps completed_at',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: UpdateMilestoneBody } } },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: MilestoneSchema } } },
  },
});

const moveRoute = createRoute({
  method: 'post',
  path: '/milestones/{id}/move',
  tags: ['milestones'],
  summary: 'Move a milestone after another (null = first)',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: MoveMilestoneBody } } },
  },
  responses: {
    200: { description: 'Moved', content: { 'application/json': { schema: MilestoneSchema } } },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/milestones/{id}',
  tags: ['milestones'],
  summary: 'Soft delete; tasks keep existing with milestone_id cleared',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' } },
});

export const registerMilestoneRoutes: RouteRegistrar = (app) => {
  app.use('/milestones/*', auth());
  app.openapi(listRoute, async (c) => {
    const { id } = c.req.valid('param');
    return c.json(await listMilestones(c.env, c.var.user, id), 200);
  });

  app.openapi(createMilestoneRoute, async (c) => {
    const { id } = c.req.valid('param');
    const created = await createMilestone(
      c.env,
      c.executionCtx,
      c.var.user,
      id,
      c.req.valid('json'),
    );
    return c.json(created, 201);
  });

  app.openapi(getRoute, async (c) => {
    const { id } = c.req.valid('param');
    return c.json(await getMilestone(c.env, c.var.user, id), 200);
  });

  app.openapi(updateRoute, async (c) => {
    const { id } = c.req.valid('param');
    const updated = await updateMilestone(
      c.env,
      c.executionCtx,
      c.var.user,
      id,
      c.req.valid('json'),
    );
    return c.json(updated, 200);
  });

  app.openapi(moveRoute, async (c) => {
    const { id } = c.req.valid('param');
    return c.json(await moveMilestone(c.env, c.var.user, id, c.req.valid('json').afterId), 200);
  });

  app.openapi(deleteRoute, async (c) => {
    const { id } = c.req.valid('param');
    await deleteMilestone(c.env, c.var.user, id);
    return c.body(null, 204);
  });
};
