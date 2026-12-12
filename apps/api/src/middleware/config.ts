import type { MiddlewareHandler } from 'hono';
import { getConfig, type AppEnv } from '../env';

/** Validates environment configuration and exposes it on the context. */
export const resolveConfig = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  c.set('config', getConfig(c.env));
  await next();
};
