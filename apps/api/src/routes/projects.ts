import {
  AppError,
  CreateProjectInput,
  ProjectDto,
  ProjectMemberSummary,
  ProjectOverviewDto,
  UpdateProjectInput,
  UserSummaryDto,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { createDb } from '../db/client';
import { auth } from '../middleware/auth';
import {
  addProjectMember,
  createProject,
  ensureAdminChannelAccess,
  getAccessibleProject,
  getProjectMilestoneCounts,
  listProjects,
  projectDetail,
  removeProjectMember,
  setProjectArchived,
  updateProject,
} from '../services/projects';
import { getMemberProgress, getTaskCounts } from '../services/tasks';
import type { RouteRegistrar } from './types';

const ProjectDtoSchema = z.object(ProjectDto.shape).openapi('ProjectDto');
const CreateProjectBody = z.object(CreateProjectInput.shape).openapi('CreateProjectInput');
const UpdateProjectBody = z.object(UpdateProjectInput.shape).openapi('UpdateProjectInput');
const MemberSummarySchema = z.object(ProjectMemberSummary.shape).openapi('ProjectMemberSummary');
const OverviewSchema = z.object(ProjectOverviewDto.shape).openapi('ProjectOverviewDto');

const listRoute = createRoute({
  method: 'get',
  path: '/projects',
  tags: ['projects'],
  summary: 'List accessible projects',
  request: {
    query: z.object({
      includeArchived: z
        .enum(['true', 'false'])
        .optional()
        .transform((value) => value === 'true'),
    }),
  },
  responses: {
    200: {
      description: 'Projects the actor can access',
      content: { 'application/json': { schema: z.array(ProjectDtoSchema) } },
    },
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/projects/{id}',
  tags: ['projects'],
  summary: 'Get a project with members (admins join its channels)',
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: {
    200: { description: 'Project', content: { 'application/json': { schema: ProjectDtoSchema } } },
    404: { description: 'Not found or no access' },
  },
});

const createProjectRoute = createRoute({
  method: 'post',
  path: '/projects',
  tags: ['projects'],
  summary: 'Create a project (admin)',
  request: {
    body: { content: { 'application/json': { schema: CreateProjectBody } }, required: true },
  },
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: ProjectDtoSchema } } },
    403: { description: 'Admin only' },
  },
});

const updateProjectRoute = createRoute({
  method: 'patch',
  path: '/projects/{id}',
  tags: ['projects'],
  summary: 'Edit a project (admin)',
  request: {
    params: z.object({ id: z.string().min(1) }),
    body: { content: { 'application/json': { schema: UpdateProjectBody } }, required: true },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: ProjectDtoSchema } } },
    409: { description: 'Project archived' },
  },
});

const archiveRoute = createRoute({
  method: 'post',
  path: '/projects/{id}/archive',
  tags: ['projects'],
  summary: 'Archive a project (admin)',
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: { 204: { description: 'Archived' } },
});

const unarchiveRoute = createRoute({
  method: 'post',
  path: '/projects/{id}/unarchive',
  tags: ['projects'],
  summary: 'Unarchive a project (admin)',
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: { 204: { description: 'Unarchived' } },
});

const membersRoute = createRoute({
  method: 'get',
  path: '/projects/{id}/members',
  tags: ['projects'],
  summary: 'List project members',
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: {
    200: {
      description: 'Members',
      content: { 'application/json': { schema: z.array(MemberSummarySchema) } },
    },
  },
});

const addMemberRoute = createRoute({
  method: 'post',
  path: '/projects/{id}/members',
  tags: ['projects'],
  summary: 'Add a project member (admin)',
  request: {
    params: z.object({ id: z.string().min(1) }),
    body: {
      content: { 'application/json': { schema: z.object({ userId: z.string().min(1) }) } },
      required: true,
    },
  },
  responses: {
    204: { description: 'Added' },
    404: { description: 'Project or user not found' },
    409: { description: 'Already a member or project archived' },
  },
});

const removeMemberRoute = createRoute({
  method: 'delete',
  path: '/projects/{id}/members/{userId}',
  tags: ['projects'],
  summary: 'Remove a project member (admin)',
  request: { params: z.object({ id: z.string().min(1), userId: z.string().min(1) }) },
  responses: {
    204: { description: 'Removed' },
    404: { description: 'Project or membership not found' },
    409: { description: 'Project archived' },
  },
});

const overviewRoute = createRoute({
  method: 'get',
  path: '/projects/{id}/overview',
  tags: ['projects'],
  summary: 'Project overview with progress and member task counts',
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: {
    200: { description: 'Overview', content: { 'application/json': { schema: OverviewSchema } } },
    404: { description: 'Not found or no access' },
  },
});

export const registerProjectRoutes: RouteRegistrar = (app) => {
  app.use('/projects', auth());
  app.use('/projects/*', auth());

  app.openapi(listRoute, async (c) => {
    const { includeArchived } = c.req.valid('query');
    return c.json(await listProjects(c.env, c.var.user, includeArchived), 200);
  });

  app.openapi(createProjectRoute, async (c) => {
    const created = await createProject(c.env, c.executionCtx, c.var.user, c.req.valid('json'));
    return c.json(created, 201);
  });

  app.openapi(getRoute, async (c) => {
    const { id } = c.req.valid('param');
    await ensureAdminChannelAccess(c.env, c.var.user, id);
    return c.json(await projectDetail(createDb(c.env.DB), c.var.user, id, c.env), 200);
  });

  app.openapi(updateProjectRoute, async (c) => {
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    if (input.name === undefined && input.description === undefined) {
      throw new AppError('validation_failed');
    }
    return c.json(await updateProject(c.env, c.var.user, id, input), 200);
  });

  app.openapi(archiveRoute, async (c) => {
    const { id } = c.req.valid('param');
    await setProjectArchived(c.env, c.executionCtx, c.var.user, id, true);
    return c.body(null, 204);
  });

  app.openapi(unarchiveRoute, async (c) => {
    const { id } = c.req.valid('param');
    await setProjectArchived(c.env, c.executionCtx, c.var.user, id, false);
    return c.body(null, 204);
  });

  app.openapi(membersRoute, async (c) => {
    const { id } = c.req.valid('param');
    const { members } = await getAccessibleProject(createDb(c.env.DB), c.var.user, id);
    return c.json(members, 200);
  });

  app.openapi(addMemberRoute, async (c) => {
    const { id } = c.req.valid('param');
    await addProjectMember(c.env, c.executionCtx, c.var.user, id, c.req.valid('json').userId);
    return c.body(null, 204);
  });

  app.openapi(removeMemberRoute, async (c) => {
    const { id, userId } = c.req.valid('param');
    await removeProjectMember(c.env, c.executionCtx, c.var.user, id, userId);
    return c.body(null, 204);
  });

  app.openapi(overviewRoute, async (c) => {
    const { id } = c.req.valid('param');
    const db = createDb(c.env.DB);
    const project = await projectDetail(db, c.var.user, id, c.env);
    const overview: z.infer<typeof OverviewSchema> = {
      project,
      progress: project.progress,
      milestoneCounts: await getProjectMilestoneCounts(c.env, id),
      taskCounts: await getTaskCounts(c.env, id),
      memberProgress: await getMemberProgress(c.env, id),
      upcomingEvents: [],
    };
    return c.json(overview, 200);
  });

  // Keep the shared user summary schema reachable from this route module's types.
  void UserSummaryDto;
};
