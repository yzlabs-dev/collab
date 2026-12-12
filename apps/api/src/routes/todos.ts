import {
  CreateTodoInput,
  MoveTodoInput,
  TodoDto,
  TodoListDto,
  TodoListQuery,
  UpdateTodoInput,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { createTodo, deleteTodo, listTodos, moveTodo, updateTodo } from '../services/todos';
import type { RouteRegistrar } from './types';

const TodoSchema = z.object(TodoDto.shape).openapi('TodoDto');
const TodoListSchema = z.object(TodoListDto.shape).openapi('TodoListDto');
const CreateTodoBody = z.object(CreateTodoInput.shape).openapi('CreateTodoInput');
const UpdateTodoBody = z.object(UpdateTodoInput.shape).openapi('UpdateTodoInput');
const MoveTodoBody = z.object(MoveTodoInput.shape).openapi('MoveTodoInput');
const IdParam = z.object({ id: z.string().min(1) });
const ListQuery = z.object({
  taskId: z.string().optional(),
  standalone: z.enum(['true', 'false']).optional(),
  done: z.enum(['true', 'false']).optional(),
});

const listRoute = createRoute({
  method: 'get',
  path: '/todos',
  tags: ['todos'],
  summary: 'List your own todos',
  request: { query: ListQuery },
  responses: {
    200: {
      description: 'Your todos',
      content: { 'application/json': { schema: TodoListSchema } },
    },
  },
});

const createRouteDefinition = createRoute({
  method: 'post',
  path: '/todos',
  tags: ['todos'],
  summary: 'Create a todo, optionally attached to a readable task',
  request: { body: { content: { 'application/json': { schema: CreateTodoBody } } } },
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: TodoSchema } } },
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/todos/{id}',
  tags: ['todos'],
  summary: 'Edit, complete or reopen your todo',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: UpdateTodoBody } } },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: TodoSchema } } },
  },
});

const moveRoute = createRoute({
  method: 'post',
  path: '/todos/{id}/move',
  tags: ['todos'],
  summary: 'Reorder your todo',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: MoveTodoBody } } },
  },
  responses: {
    200: { description: 'Moved', content: { 'application/json': { schema: TodoSchema } } },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/todos/{id}',
  tags: ['todos'],
  summary: 'Soft delete your todo',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' } },
});

export const registerTodoRoutes: RouteRegistrar = (app) => {
  app.use('/todos', auth());
  app.use('/todos/*', auth());

  app.openapi(listRoute, async (c) => {
    const raw = c.req.query();
    const query = TodoListQuery.parse({
      taskId: raw.taskId,
      standalone: raw.standalone,
      done: raw.done,
    });
    return c.json(await listTodos(c.env, c.var.user, query), 200);
  });

  app.openapi(createRouteDefinition, async (c) => {
    return c.json(await createTodo(c.env, c.var.user, c.req.valid('json')), 201);
  });

  app.openapi(updateRoute, async (c) => {
    return c.json(
      await updateTodo(c.env, c.var.user, c.req.valid('param').id, c.req.valid('json')),
      200,
    );
  });

  app.openapi(moveRoute, async (c) => {
    return c.json(
      await moveTodo(c.env, c.var.user, c.req.valid('param').id, c.req.valid('json')),
      200,
    );
  });

  app.openapi(deleteRoute, async (c) => {
    await deleteTodo(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });
};
