import { MeDto, UpdateMeInput } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/client';
import { users, type UserRow } from '../db/schema';
import { clearSessionCookie } from '../lib/cookies';
import { auth } from '../middleware/auth';
import { notifySessionRevoked, revokeSession } from '../services/sessions';
import type { RouteRegistrar } from './types';

const MeResponse = z.object(MeDto.shape).openapi('MeDto');
const UpdateMeBody = z.object(UpdateMeInput.shape).openapi('UpdateMeInput');

function toMe(user: UserRow) {
  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      role: user.role,
      timezone: user.timezone,
    },
    unreadNotifications: 0,
    preferencesSummary: {},
  };
}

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

const updateMeRoute = createRoute({
  method: 'patch',
  path: '/me',
  tags: ['account'],
  summary: 'Update name or timezone',
  request: {
    body: { content: { 'application/json': { schema: UpdateMeBody } }, required: true },
  },
  responses: {
    200: {
      description: 'Updated user',
      content: { 'application/json': { schema: MeResponse } },
    },
    422: { description: 'Validation failed (including non-IANA timezone)' },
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
    const [row] = await createDb(c.env.DB)
      .select()
      .from(users)
      .where(eq(users.id, c.var.user.id))
      .limit(1);
    if (!row) {
      throw new Error('Authenticated user row disappeared');
    }
    return c.json(toMe(row), 200);
  });

  app.openapi(updateMeRoute, async (c) => {
    const input = c.req.valid('json');
    const db = createDb(c.env.DB);
    await db
      .update(users)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        updatedAt: Date.now(),
      })
      .where(eq(users.id, c.var.user.id))
      .run();

    const [row] = await db.select().from(users).where(eq(users.id, c.var.user.id)).limit(1);
    if (!row) {
      throw new Error('Authenticated user row disappeared');
    }
    return c.json(toMe(row), 200);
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
