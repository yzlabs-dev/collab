import { AppError } from '@collab/shared';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

/** Requires `auth` earlier in the chain and an `admin` role. */
export const requireAdmin = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  if (c.var.user.role !== 'admin') {
    throw new AppError('forbidden');
  }
  await next();
};
