import { CreateInviteInput, InviteDto, InviteStatus, UnixMs } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { desc } from 'drizzle-orm';
import { createDb } from '../db/client';
import { emailLog } from '../db/schema';
import { auth } from '../middleware/auth';
import { rateLimits } from '../middleware/rateLimit';
import { requireAdmin } from '../middleware/require-admin';
import { createInvite, listInvites, resendInvite, revokeInvite } from '../services/invites';
import type { RouteRegistrar } from './types';

const CreateInviteBody = z.object(CreateInviteInput.shape).openapi('CreateInviteInput');
const InviteDtoSchema = z.object(InviteDto.shape).openapi('InviteDto');

const listRoute = createRoute({
  method: 'get',
  path: '/admin/invites',
  tags: ['admin'],
  summary: 'List invites',
  request: { query: z.object({ status: InviteStatus.optional() }) },
  responses: {
    200: {
      description: 'Invites, newest first',
      content: { 'application/json': { schema: z.array(InviteDtoSchema) } },
    },
  },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/admin/invites',
  tags: ['admin'],
  summary: 'Create and email an invite',
  request: {
    body: { content: { 'application/json': { schema: CreateInviteBody } }, required: true },
  },
  responses: {
    201: {
      description: 'Invite created',
      content: { 'application/json': { schema: InviteDtoSchema } },
    },
    409: { description: 'Email already in use or invite already open' },
  },
});

const resendRoute = createRoute({
  method: 'post',
  path: '/admin/invites/{id}/resend',
  tags: ['admin'],
  summary: 'Rotate the token and resend the invite',
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: {
    204: { description: 'Invite resent' },
    404: { description: 'Invite not found or closed' },
    429: { description: 'Resend limit reached' },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/admin/invites/{id}',
  tags: ['admin'],
  summary: 'Revoke an invite',
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: {
    204: { description: 'Invite revoked' },
    404: { description: 'Invite not found or closed' },
  },
});

const EmailLogItem = z
  .object({
    id: z.string(),
    userId: z.string().nullable(),
    toEmail: z.string(),
    template: z.string(),
    status: z.string(),
    providerMessageId: z.string().nullable(),
    error: z.string().nullable(),
    createdAt: UnixMs,
  })
  .openapi('EmailLogItem');

const emailLogRoute = createRoute({
  method: 'get',
  path: '/admin/email-log',
  tags: ['admin'],
  summary: 'Recent outbound email attempts (no bodies or tokens)',
  responses: {
    200: {
      description: 'Recent email_log rows, newest first',
      content: {
        'application/json': { schema: z.object({ items: z.array(EmailLogItem) }) },
      },
    },
  },
});

export const registerAdminInviteRoutes: RouteRegistrar = (app) => {
  app.use('/admin/*', auth(), requireAdmin());
  // 20 invites/resends per hour per admin, in addition to the default bucket.
  app.use('/admin/invites', rateLimits.adminInvite);
  app.use('/admin/invites/:id/resend', rateLimits.adminInvite);

  app.openapi(listRoute, async (c) => {
    const { status } = c.req.valid('query');
    const items = await listInvites(createDb(c.env.DB), status);
    return c.json(items, 200);
  });

  app.openapi(createRouteDef, async (c) => {
    const { email } = c.req.valid('json');
    const invite = await createInvite(c.env, c.var.user, email);
    return c.json(invite, 201);
  });

  app.openapi(resendRoute, async (c) => {
    const { id } = c.req.valid('param');
    await resendInvite(c.env, id, c.var.user);
    return c.body(null, 204);
  });

  app.openapi(deleteRoute, async (c) => {
    const { id } = c.req.valid('param');
    await revokeInvite(createDb(c.env.DB), id);
    return c.body(null, 204);
  });

  app.openapi(emailLogRoute, async (c) => {
    const rows = await createDb(c.env.DB)
      .select()
      .from(emailLog)
      .orderBy(desc(emailLog.createdAt))
      .limit(50);
    return c.json(
      {
        items: rows.map((row) => ({
          id: row.id,
          userId: row.userId,
          toEmail: row.toEmail,
          template: row.template,
          status: row.status,
          providerMessageId: row.providerMessageId,
          error: row.error,
          createdAt: row.createdAt,
        })),
      },
      200,
    );
  });
};
