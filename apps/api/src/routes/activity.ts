import { ActivityItemDto, AppError, PageQuery, pageSchema } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { listPersonalActivity, listProjectActivity } from '../services/activityFeed';
import type { RouteRegistrar } from './types';

const ActivityItemSchema = z.object(ActivityItemDto.shape).openapi('ActivityItemDto');
const ActivityPageSchema = z.object(pageSchema(ActivityItemSchema).shape).openapi('ActivityPage');
const IdParam = z.object({ id: z.string().min(1) });
const RawPageQuery = z.object({
  cursor: z.string().optional(),
  limit: z.string().optional(),
});

function parsePageQuery(raw: z.infer<typeof RawPageQuery>): PageQuery {
  const parsed = PageQuery.safeParse(raw);
  if (!parsed.success) {
    throw new AppError('validation_failed', 'Invalid pagination query', {
      issues: parsed.error.issues,
    });
  }
  return parsed.data;
}

const projectActivityRoute = createRoute({
  method: 'get',
  path: '/projects/{id}/activity',
  tags: ['activity'],
  summary: 'Project activity feed, newest first',
  request: { params: IdParam, query: RawPageQuery },
  responses: {
    200: {
      description: 'Project-audience activity the actor may see',
      content: { 'application/json': { schema: ActivityPageSchema } },
    },
    404: { description: 'Project not found or not accessible' },
  },
});

const personalActivityRoute = createRoute({
  method: 'get',
  path: '/activity',
  tags: ['activity'],
  summary: 'Personal activity feed',
  request: { query: RawPageQuery },
  responses: {
    200: {
      description: 'Accessible project events, the actor’s own events and admin events',
      content: { 'application/json': { schema: ActivityPageSchema } },
    },
  },
});

export const registerActivityRoutes: RouteRegistrar = (app) => {
  app.use('/activity', auth());
  app.use('/projects/:id/activity', auth());

  app.openapi(projectActivityRoute, async (c) => {
    const { id } = c.req.valid('param');
    const page = await listProjectActivity(
      c.env,
      c.var.user,
      id,
      parsePageQuery(c.req.valid('query')),
    );
    return c.json(page, 200);
  });

  app.openapi(personalActivityRoute, async (c) => {
    const page = await listPersonalActivity(
      c.env,
      c.var.user,
      parsePageQuery(c.req.valid('query')),
    );
    return c.json(page, 200);
  });
};
