import { MeDto } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { createDb } from '../db/client';
import { clearSessionCookie } from '../lib/cookies';
import { auth } from '../middleware/auth';
import { notifySessionRevoked, revokeSession } from '../services/sessions';
import type { RouteRegistrar } from './types';

const MeResponse = z.object(MeDto.shape).openapi('MeDto');

const meRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['account'],
  summary: 'Current user and lightweight session data',
  responses: {
    200: {
      description: 'Current user',
      content: { 'application/json': { schema: MeResponse } },
    },
    401: { description: 'Not signed in' },
  },
});

const logoutRoute = createRoute({
  method: 'post',
  path: '/auth/logout',
  tags: ['auth'],
  summary: 'Revoke the current session',
  responses: { 204: { description: 'Signed out' } },
});

export const registerMeRoutes: RouteRegistrar = (app) => {
  app.use('/me', auth());
  app.use('/auth/logout', auth());

  app.openapi(meRoute, async (c) => {
    return c.json(
      {
        user: {
          id: c.var.user.id,
          email: c.var.user.email,
          name: c.var.user.name,
          avatarUrl: c.var.user.avatarUrl,
          role: c.var.user.role,
          timezone: c.var.user.timezone,
        },
        unreadNotifications: 0,
        preferencesSummary: {},
      },
      200,
    );
  });

  app.openapi(logoutRoute, async (c) => {
    await revokeSession(createDb(c.env.DB), c.var.session.id, c.var.user.id);
    await notifySessionRevoked(c.env, {
      userId: c.var.user.id,
      sessionId: c.var.session.id,
    });
    clearSessionCookie(c, c.var.config);
    return c.body(null, 204);
  });
};
