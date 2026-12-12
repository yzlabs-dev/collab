import { createRoute, z } from '@hono/zod-openapi';
import { setSessionCookie } from '../lib/cookies';
import { rateLimits } from '../middleware/rateLimit';
import { beginGoogleSignIn, completeGoogleSignIn } from '../services/oauth/google';
import {
  clearOAuthStateCookie,
  readOAuthStateCookie,
  setOAuthStateCookie,
} from '../services/oauth/cookies';
import type { RouteRegistrar } from './types';

const startRoute = createRoute({
  method: 'get',
  path: '/auth/google/start',
  tags: ['auth'],
  summary: 'Begin Google sign-in with PKCE',
  request: {
    query: z.object({
      invite: z.string().min(1).optional(),
      next: z.string().max(512).optional(),
    }),
  },
  responses: { 302: { description: 'Redirect to Google' } },
});

const callbackRoute = createRoute({
  method: 'get',
  path: '/auth/google/callback',
  tags: ['auth'],
  summary: 'Google OAuth callback',
  request: {
    query: z.object({
      code: z.string().optional(),
      state: z.string().optional(),
      error: z.string().optional(),
    }),
  },
  responses: { 302: { description: 'Redirect into the app' } },
});

export const registerGoogleAuthRoutes: RouteRegistrar = (app) => {
  app.use('/auth/google/start', rateLimits.auth);
  app.use('/auth/google/callback', rateLimits.auth);

  app.openapi(startRoute, async (c) => {
    const { invite, next } = c.req.valid('query');
    const result = await beginGoogleSignIn(c.env, c.var.config, {
      inviteToken: invite,
      next,
    });
    setOAuthStateCookie(c, result.cookie);
    return c.redirect(result.url, 302);
  });

  app.openapi(callbackRoute, async (c) => {
    const { code, state, error } = c.req.valid('query');
    const cookie = readOAuthStateCookie(c);
    clearOAuthStateCookie(c);

    if (error || !code || !state || !cookie) {
      return c.redirect('/login?error=oauth_failed', 302);
    }

    const result = await completeGoogleSignIn(c.env, c.var.config, {
      code,
      state,
      cookie,
      request: c.req.raw,
    });
    if (result.sessionToken) {
      setSessionCookie(c, c.var.config, result.sessionToken);
    }
    return c.redirect(result.redirectTo, 302);
  });
};
