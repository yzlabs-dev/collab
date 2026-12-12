import { AppError } from '@collab/shared';
import type { MiddlewareHandler } from 'hono';
import { createDb } from '../db/client';
import { readSessionToken } from '../lib/cookies';
import { rateLimits } from './rateLimit';
import { ensureBootstrap } from '../services/bootstrap';
import { validateSession } from '../services/sessions';
import type { AppEnv } from '../env';

/**
 * Requires a valid session cookie. Loads the user on every request, so role and
 * status changes take effect immediately. Rejects with 401 `unauthorized`.
 */
export const auth = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  // First request that needs auth seeds the first admin and #general.
  await ensureBootstrap(c.env);

  const token = readSessionToken(c, c.var.config);
  if (!token) {
    throw new AppError('unauthorized');
  }

  const validated = await validateSession(createDb(c.env.DB), token);
  if (!validated) {
    throw new AppError('unauthorized');
  }

  c.set('user', validated.user);
  c.set('session', validated.session);

  // Everything else: 300 requests per minute per authenticated user. Stricter
  // presets run in addition on the routes listed in §10.
  await rateLimits.default(c, next);
};
