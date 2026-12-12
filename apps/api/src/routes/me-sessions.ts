import { AppError, SessionDto } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { and, eq, isNull } from 'drizzle-orm';
import { createDb } from '../db/client';
import { sessions } from '../db/schema';
import { auth } from '../middleware/auth';
import {
  listSessions,
  notifySessionRevoked,
  revokeOthers,
  revokeSession,
} from '../services/sessions';
import type { RouteRegistrar } from './types';

const SessionDtoSchema = z.object(SessionDto.shape).openapi('SessionDto');

/**
 * Friendly device label from the stored user agent. Not security-sensitive;
 * unknown agents fall back to a generic label.
 */
export function deviceLabel(userAgent: string | null): string {
  if (!userAgent) {
    return 'Unknown device';
  }
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\//.test(userAgent)
      ? 'Opera'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : 'Browser';
  const os = /iPhone|iPad|iPod/.test(userAgent)
    ? 'iOS'
    : /Android/.test(userAgent)
      ? 'Android'
      : /Windows/.test(userAgent)
        ? 'Windows'
        : /Mac OS X/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : null;
  return os ? `${browser} on ${os}` : browser;
}

const listRoute = createRoute({
  method: 'get',
  path: '/me/sessions',
  tags: ['account'],
  summary: 'Active sessions for the current user',
  responses: {
    200: {
      description: 'Sessions, most recently used first',
      content: { 'application/json': { schema: z.array(SessionDtoSchema) } },
    },
  },
});

const revokeRoute = createRoute({
  method: 'delete',
  path: '/me/sessions/{id}',
  tags: ['account'],
  summary: "Revoke one of the current user's sessions",
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: {
    204: { description: 'Session revoked' },
    404: { description: 'Session not found for this user' },
  },
});

const revokeOthersRoute = createRoute({
  method: 'post',
  path: '/me/sessions/revoke-others',
  tags: ['account'],
  summary: 'Revoke every other session',
  responses: { 204: { description: 'Other sessions revoked' } },
});

export const registerMeSessionRoutes: RouteRegistrar = (app) => {
  app.use('/me/sessions', auth());
  app.use('/me/sessions/*', auth());

  app.openapi(listRoute, async (c) => {
    const rows = await listSessions(createDb(c.env.DB), c.var.user.id);
    return c.json(
      rows.map((row) => ({
        id: row.id,
        userAgent: row.userAgent,
        country: row.country,
        lastUsedAt: row.lastUsedAt,
        createdAt: row.createdAt,
        current: row.id === c.var.session.id,
        deviceLabel: deviceLabel(row.userAgent),
      })),
      200,
    );
  });

  app.openapi(revokeRoute, async (c) => {
    const { id } = c.req.valid('param');
    const db = createDb(c.env.DB);
    const [owned] = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(eq(sessions.id, id), eq(sessions.userId, c.var.user.id), isNull(sessions.revokedAt)),
      )
      .limit(1);
    if (!owned) {
      throw new AppError('not_found');
    }
    await revokeSession(db, id, c.var.user.id);
    await notifySessionRevoked(c.env, { userId: c.var.user.id, sessionId: id });
    return c.body(null, 204);
  });

  app.openapi(revokeOthersRoute, async (c) => {
    const db = createDb(c.env.DB);
    const before = await listSessions(db, c.var.user.id);
    await revokeOthers(db, c.var.user.id, c.var.session.id);
    for (const session of before) {
      if (session.id !== c.var.session.id) {
        await notifySessionRevoked(c.env, {
          userId: c.var.user.id,
          sessionId: session.id,
        });
      }
    }
    return c.body(null, 204);
  });
};
