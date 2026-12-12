import { UnixMs, AppError } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import type { RouteRegistrar } from './types';

const HealthResponse = z
  .object({
    ok: z.literal(true),
    time: UnixMs,
  })
  .openapi('HealthResponse');

const healthRoute = createRoute({
  method: 'get',
  path: '/health',
  tags: ['meta'],
  summary: 'Liveness and database reachability',
  responses: {
    200: {
      description: 'Service is healthy',
      content: { 'application/json': { schema: HealthResponse } },
    },
  },
});

export const registerHealthRoutes: RouteRegistrar = (app) => {
  app.openapi(healthRoute, async (c) => {
    if (c.env.DB) {
      try {
        await c.env.DB.prepare('SELECT 1').first();
      } catch {
        throw new AppError('internal', 'Database health check failed');
      }
    }
    return c.json({ ok: true as const, time: Date.now() }, 200);
  });
};
