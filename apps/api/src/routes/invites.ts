import { AppError, InviteCheckDto } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { createDb } from '../db/client';
import { rateLimits } from '../middleware/rateLimit';
import { maskedInviteEmail, validateInviteToken } from '../services/invites';
import type { RouteRegistrar } from './types';

const InviteCheckResponse = z
  .object({
    valid: z.boolean(),
    maskedEmail: z.string().optional(),
    invitedByName: z.string().optional(),
  })
  .openapi('InviteCheckDto');

const checkRoute = createRoute({
  method: 'get',
  path: '/auth/invites/{token}',
  tags: ['auth'],
  summary: 'Validate a public invite link',
  request: {
    params: z.object({ token: z.string().min(1) }),
  },
  responses: {
    200: {
      description: 'Invite is valid',
      content: { 'application/json': { schema: InviteCheckResponse } },
    },
    400: { description: 'Invite is invalid, expired, revoked or accepted' },
  },
});

export const registerInviteRoutes: RouteRegistrar = (app) => {
  app.use('/auth/invites/:token', rateLimits.invite);

  app.openapi(checkRoute, async (c) => {
    const { token } = c.req.valid('param');
    const valid = await validateInviteToken(createDb(c.env.DB), token);
    if (!valid) {
      throw new AppError('invite_invalid');
    }
    const payload: InviteCheckDto = {
      valid: true,
      maskedEmail: maskedInviteEmail(valid.invite),
      invitedByName: valid.invitedByName,
    };
    return c.json(payload, 200);
  });
};
