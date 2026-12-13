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

  const source = c.req.header('origin') ?? c.req.header('referer');
  const sourceOrigin = source ? originOf(source) : null;
  if (!sourceOrigin) {
    throw new AppError('forbidden');
  }

  // Accept the configured public origin, or the origin the request actually
  // arrived on. The latter keeps the check honest behind a local dev proxy and
  // a custom domain, where `APP_ORIGIN` and the served host can differ; the
  // browser sets `Host` from the URL the user navigated to, so it cannot be
  // forged cross-site.
  const allowed = new Set<string>([new URL(c.var.config.APP_ORIGIN).origin]);
  const requestUrl = new URL(c.req.url);
  if (requestUrl.host && requestUrl.protocol.startsWith('http')) {
    allowed.add(requestUrl.origin);
  }
  if (!allowed.has(sourceOrigin)) {
    throw new AppError('forbidden');
  }

  await next();
};
