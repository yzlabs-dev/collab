import {
  CreateTaskInput,
  MeProgressDto,
  MoveTaskInput,
  TaskDto,
  TaskListDto,
  TaskListQuery,
  UpdateTaskInput,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import {
  createTask,
  deleteTask,
  getMeProgress,
  getTask,
  listTasks,
  moveTask,
  publishTask,
  updateTask,
} from '../services/tasks';
import type { RouteRegistrar } from './types';

const TaskSchema = z.object(TaskDto.shape).openapi('TaskDto');
const TaskListSchema = z.object(TaskListDto.shape).openapi('TaskListDto');
const CreateTaskBody = z.object(CreateTaskInput.shape).openapi('CreateTaskInput');
const UpdateTaskBody = z.object(UpdateTaskInput.shape).openapi('UpdateTaskInput');
const MoveTaskBody = z.object(MoveTaskInput.shape).openapi('MoveTaskInput');
const MeProgressSchema = z.object(MeProgressDto.shape).openapi('MeProgressDto');
const IdParam = z.object({ id: z.string().min(1) });
const oneOrMany = z.union([z.string(), z.array(z.string())]).optional();

const ListQuery = z.object({
  scope: z.enum(['personal', 'project']).optional(),
  projectId: z.string().optional(),
  milestoneId: z.string().optional(),
  assigneeId: z.string().optional(),
  status: oneOrMany,
  priority: oneOrMany,
  dueBefore: z.string().optional(),
  dueAfter: z.string().optional(),
  q: z.string().optional(),
  cursor: z.string().optional(),
  limit: z.string().optional(),
  view: z.enum(['board']).optional(),
});

function toArray(value: string | string[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value : [value];
}

function parseQuery(raw: z.infer<typeof ListQuery>): TaskListQuery {
  return TaskListQuery.parse({
    ...raw,
    status: toArray(raw.status),
    priority: toArray(raw.priority),
    limit: raw.limit === undefined ? (raw.view === 'board' ? 200 : undefined) : Number(raw.limit),
  });
}

const listRoute = createRoute({
  method: 'get',
  path: '/tasks',
  tags: ['tasks'],
  summary: 'List tasks the actor can read (board or paged)',
  request: { query: ListQuery },
  responses: {
    200: {
      description: 'Tasks',
      content: { 'application/json': { schema: TaskListSchema } },
    },
  },
});

const createTaskRoute = createRoute({
  method: 'post',
  path: '/tasks',
  tags: ['tasks'],
  summary: 'Create a project or personal task',
  request: { body: { content: { 'application/json': { schema: CreateTaskBody } } } },
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: TaskSchema } } },
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/tasks/{id}',
  tags: ['tasks'],
  summary: 'Get a task with todo and comment counts',
  request: { params: IdParam },
  responses: {
    200: { description: 'Task', content: { 'application/json': { schema: TaskSchema } } },
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/tasks/{id}',
  tags: ['tasks'],
  summary: 'Update a task with optimistic versioning',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: UpdateTaskBody } } },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: TaskSchema } } },
  },
});

const moveRoute = createRoute({
  method: 'post',
  path: '/tasks/{id}/move',
  tags: ['tasks'],
  summary: 'Move a task to a status and position atomically',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: MoveTaskBody } } },
  },
  responses: {
    200: { description: 'Moved', content: { 'application/json': { schema: TaskSchema } } },
  },
});

const publishRoute = createRoute({
  method: 'post',
  path: '/tasks/{id}/publish',
  tags: ['tasks'],
  summary: 'Publish a private task as public (author only)',
  request: { params: IdParam },
  responses: {
    200: { description: 'Published', content: { 'application/json': { schema: TaskSchema } } },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/tasks/{id}',
  tags: ['tasks'],
  summary: 'Soft delete a task',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' } },
});

const meProgressRoute = createRoute({
  method: 'get',
  path: '/me/progress',
  tags: ['tasks'],
  summary: 'Assigned public task progress for the actor',
  responses: {
    200: {
      description: 'Progress',
      content: { 'application/json': { schema: MeProgressSchema } },
    },
  },
});

export const registerTaskRoutes: RouteRegistrar = (app) => {
  app.use('/tasks', auth());
  app.use('/tasks/*', auth());
  app.use('/me/progress', auth());

  app.openapi(listRoute, async (c) => {
    const query = parseQuery(c.req.valid('query'));
    return c.json(await listTasks(c.env, c.var.user, query), 200);
  });

  app.openapi(createTaskRoute, async (c) => {
    const created = await createTask(c.env, c.executionCtx, c.var.user, c.req.valid('json'));
    return c.json(created, 201);
  });

  app.openapi(getRoute, async (c) => {
    return c.json(await getTask(c.env, c.var.user, c.req.valid('param').id), 200);
  });

  app.openapi(updateRoute, async (c) => {
    const updated = await updateTask(
      c.env,
      c.executionCtx,
      c.var.user,
      c.req.valid('param').id,
      c.req.valid('json'),
    );
    return c.json(updated, 200);
  });

  app.openapi(moveRoute, async (c) => {
    const moved = await moveTask(
      c.env,
      c.executionCtx,
      c.var.user,
      c.req.valid('param').id,
      c.req.valid('json'),
    );
    return c.json(moved, 200);
  });

  app.openapi(publishRoute, async (c) => {
    return c.json(await publishTask(c.env, c.var.user, c.req.valid('param').id), 200);
  });

  app.openapi(deleteRoute, async (c) => {
    await deleteTask(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(meProgressRoute, async (c) => {
    return c.json(await getMeProgress(c.env, c.var.user), 200);
  });
};
