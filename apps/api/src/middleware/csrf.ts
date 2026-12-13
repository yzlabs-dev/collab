import { AppError } from '@collab/shared';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

const MUTATING_METHODS: Record<string, true> = {
  POST: true,
  PUT: true,
  PATCH: true,
  DELETE: true,
};

function originOf(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * CSRF defence for cookie-authenticated writes (AUTH_AND_PERMISSIONS.md §5):
 * requires `X-Requested-With: collab` and a same-origin `Origin`, falling back
 * to a same-origin `Referer` only when `Origin` is absent.
 */
export const csrf = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  // Dev/test-only routes include a server-to-server OAuth token exchange that
  // has no Origin. The whole module is compiled out of production.
  if (__TEST_SUPPORT__ && c.req.path.includes('/__test/')) {
    await next();
    return;
  }

  if (!MUTATING_METHODS[c.req.method]) {
    await next();
    return;
  }

  if (c.req.header('x-requested-with') !== 'collab') {
    throw new AppError('forbidden');
  }

  const appOrigin = new URL(c.var.config.APP_ORIGIN).origin;
  const source = c.req.header('origin') ?? c.req.header('referer');
  if (!source || originOf(source) !== appOrigin) {
    throw new AppError('forbidden');
  }

  await next();
};
