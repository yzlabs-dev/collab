import { UserSummaryDto } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { asc, eq } from 'drizzle-orm';
import { createDb } from '../db/client';
import { users } from '../db/schema';
import { auth } from '../middleware/auth';
import type { RouteRegistrar } from './types';

const UserSummarySchema = z.object(UserSummaryDto.shape).openapi('UserSummaryDto');

const listRoute = createRoute({
  method: 'get',
  path: '/users',
  tags: ['account'],
  summary: 'Active member directory',
  responses: {
    200: {
      description: 'Active users',
      content: { 'application/json': { schema: z.array(UserSummarySchema) } },
    },
  },
});

export const registerUserRoutes: RouteRegistrar = (app) => {
  app.use('/users', auth());

  app.openapi(listRoute, async (c) => {
    const rows = await createDb(c.env.DB)
      .select({ id: users.id, name: users.name, avatarUrl: users.avatarUrl })
      .from(users)
      .where(eq(users.status, 'active'))
      .orderBy(asc(users.name));
    return c.json(rows, 200);
  });
};
