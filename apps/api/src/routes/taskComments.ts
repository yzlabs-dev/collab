import { CommentDto, CommentListDto, CreateCommentInput, UpdateCommentInput } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import {
  createComment,
  deleteComment,
  listComments,
  updateComment,
} from '../services/taskComments';
import type { RouteRegistrar } from './types';

const CommentSchema = z.object(CommentDto.shape).openapi('CommentDto');
const CommentListSchema = z.object(CommentListDto.shape).openapi('CommentListDto');
const CreateCommentBody = z.object(CreateCommentInput.shape).openapi('CreateCommentInput');
const UpdateCommentBody = z.object(UpdateCommentInput.shape).openapi('UpdateCommentInput');
const IdParam = z.object({ id: z.string().min(1) });

const listRoute = createRoute({
  method: 'get',
  path: '/tasks/{id}/comments',
  tags: ['comments'],
  summary: 'List comments oldest first',
  request: {
    params: IdParam,
    query: z.object({ cursor: z.string().optional(), limit: z.string().optional() }),
  },
  responses: {
    200: {
      description: 'Comments',
      content: { 'application/json': { schema: CommentListSchema } },
    },
  },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/tasks/{id}/comments',
  tags: ['comments'],
  summary: 'Comment on a public task with validated mentions',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: CreateCommentBody } } },
  },
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: CommentSchema } } },
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/task-comments/{id}',
  tags: ['comments'],
  summary: 'Edit your comment (sets edited_at)',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: UpdateCommentBody } } },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: CommentSchema } } },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/task-comments/{id}',
  tags: ['comments'],
  summary: 'Soft delete your comment, or any comment as an admin',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' } },
});

export const registerCommentRoutes: RouteRegistrar = (app) => {
  app.use('/tasks/*', auth());
  app.use('/task-comments/*', auth());

  app.openapi(listRoute, async (c) => {
    const { cursor, limit } = c.req.valid('query');
    const parsed = z.coerce.number().int().min(1).max(100).default(50).parse(limit);
    return c.json(
      await listComments(c.env, c.var.user, c.req.valid('param').id, cursor, parsed),
      200,
    );
  });

  app.openapi(createRouteDef, async (c) => {
    const created = await createComment(
      c.env,
      c.executionCtx,
      c.var.user,
      c.req.valid('param').id,
      c.req.valid('json').body,
    );
    return c.json(created, 201);
  });

  app.openapi(updateRoute, async (c) => {
    return c.json(
      await updateComment(c.env, c.var.user, c.req.valid('param').id, c.req.valid('json').body),
      200,
    );
  });

  app.openapi(deleteRoute, async (c) => {
    await deleteComment(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });
};
