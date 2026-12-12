import { isAppError } from '@collab/shared';
import type { MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';

/**
 * Emits one structured JSON log line per request. Never logs headers, cookies,
 * tokens or bodies.
 */
export const structuredLogger = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  const startedAt = performance.now();
  const requestId = c.get('requestId');
  const method = c.req.method;
  const path = new URL(c.req.url).pathname;

  const write = (status: number): void => {
    console.log(
      JSON.stringify({
        level: 'info',
        requestId,
        method,
        path,
        status,
        durationMs: Math.round(performance.now() - startedAt),
      }),
    );
  };

  try {
    await next();
    write(c.res.status);
  } catch (error) {
    write(isAppError(error) ? error.status : error instanceof z.ZodError ? 422 : 500);
    throw error;
  }
};
