import { AdminUpdateUserInput, AdminUserDto, AppError } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { createDb } from '../db/client';
import { auth } from '../middleware/auth';
import { requireAdmin } from '../middleware/require-admin';
import { listAdminUsers, updateAdminUser } from '../services/users-admin';
import type { RouteRegistrar } from './types';

const AdminUserDtoSchema = z.object(AdminUserDto.shape).openapi('AdminUserDto');
const AdminUpdateBody = z.object(AdminUpdateUserInput.shape).openapi('AdminUpdateUserInput');

const listRoute = createRoute({
  method: 'get',
  path: '/admin/users',
  tags: ['admin'],
  summary: 'List all users',
  responses: {
    200: {
      description: 'Users, oldest first',
      content: { 'application/json': { schema: z.array(AdminUserDtoSchema) } },
    },
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/admin/users/{id}',
  tags: ['admin'],
  summary: 'Promote, demote, disable or enable a user',
  request: {
    params: z.object({ id: z.string().min(1) }),
    body: { content: { 'application/json': { schema: AdminUpdateBody } }, required: true },
  },
  responses: {
    200: {
      description: 'Updated user',
      content: { 'application/json': { schema: AdminUserDtoSchema } },
    },
    404: { description: 'User not found' },
    409: { description: 'Last active admin cannot be demoted or disabled' },
  },
});

export const registerAdminUserRoutes: RouteRegistrar = (app) => {
  app.use('/admin/*', auth(), requireAdmin());

  app.openapi(listRoute, async (c) => {
    return c.json(await listAdminUsers(createDb(c.env.DB)), 200);
  });

  app.openapi(updateRoute, async (c) => {
    const { id } = c.req.valid('param');
    const input = c.req.valid('json');
    if (input.role === undefined && input.status === undefined) {
      throw new AppError('validation_failed');
    }
    return c.json(await updateAdminUser(createDb(c.env.DB), c.env, id, input), 200);
  });
};
