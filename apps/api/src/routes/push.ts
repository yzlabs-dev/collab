import {
  AppError,
  PushSubscriptionInput,
  PushSubscriptionDto,
  PushSubscriptionSummaryDto,
  PushTestResultDto,
  VapidPublicKeyDto,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { readVapidPublicKey } from '../lib/push/config';
import {
  listPushSubscriptions,
  registerPushSubscription,
  removePushSubscription,
  sendTestPush,
} from '../services/push';
import { deviceLabel } from './me-sessions';
import type { RouteRegistrar } from './types';

const VapidKeySchema = z.object(VapidPublicKeyDto.shape).openapi('VapidPublicKeyDto');
const SubscriptionSchema = z.object(PushSubscriptionDto.shape).openapi('PushSubscriptionDto');
const SubscriptionSummarySchema = z
  .object(PushSubscriptionSummaryDto.shape)
  .openapi('PushSubscriptionSummaryDto');
const TestResultSchema = z.object(PushTestResultDto.shape).openapi('PushTestResultDto');
const SubscriptionBody = z.object(PushSubscriptionInput.shape).openapi('PushSubscriptionInput');
const IdParam = z.object({ id: z.string().min(1) });

/** Test pushes are user-triggered and cost one request per device. */
const pushTestLimit = rateLimit({
  name: 'push-test',
  limit: 5,
  windowMs: 60 * 60 * 1000,
  by: 'user',
});

const vapidKeyRoute = createRoute({
  method: 'get',
  path: '/push/vapid-public-key',
  tags: ['push'],
  summary: 'VAPID public key for PushManager.subscribe()',
  responses: {
    200: {
      description: 'The application server public key',
      content: { 'application/json': { schema: VapidKeySchema } },
    },
    404: { description: 'Push is not configured on this deployment' },
  },
});

const listSubscriptionsRoute = createRoute({
  method: 'get',
  path: '/push/subscriptions',
  tags: ['push'],
  summary: "List the current user's subscribed devices",
  responses: {
    200: {
      description: 'Active subscriptions, newest first',
      content: { 'application/json': { schema: z.array(SubscriptionSummarySchema) } },
    },
  },
});

const subscribeRoute = createRoute({
  method: 'post',
  path: '/push/subscriptions',
  tags: ['push'],
  summary: 'Create or update the current device subscription',
  request: {
    body: {
      content: { 'application/json': { schema: SubscriptionBody } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Subscription stored',
      content: { 'application/json': { schema: SubscriptionSchema } },
    },
    404: { description: 'Endpoint belongs to another user' },
    422: { description: 'Malformed subscription keys' },
  },
});

const unsubscribeRoute = createRoute({
  method: 'delete',
  path: '/push/subscriptions/{id}',
  tags: ['push'],
  summary: "Delete one of the current user's subscriptions",
  request: { params: IdParam },
  responses: {
    204: { description: 'Subscription deleted' },
    404: { description: 'Subscription not found for this user' },
  },
});

const testPushRoute = createRoute({
  method: 'post',
  path: '/push/test',
  tags: ['push'],
  summary: 'Send a test notification to the caller’s devices',
  responses: {
    200: {
      description: 'Test notification delivery count',
      content: { 'application/json': { schema: TestResultSchema } },
    },
    404: { description: 'Push is not configured on this deployment' },
    429: { description: 'Rate limited' },
  },
});

export const registerPushRoutes: RouteRegistrar = (app) => {
  app.use('/push/subscriptions', auth());
  app.use('/push/subscriptions/*', auth());
  app.use('/push/test', auth(), pushTestLimit);

  app.openapi(vapidKeyRoute, async (c) => {
    const publicKey = readVapidPublicKey(c.env);
    if (!publicKey) {
      throw new AppError('not_found', 'Push is not configured');
    }
    return c.json({ publicKey }, 200);
  });

  app.openapi(listSubscriptionsRoute, async (c) => {
    const rows = await listPushSubscriptions(c.env, c.var.user.id, c.var.session.id);
    return c.json(
      rows.map((row) => ({ ...row, deviceLabel: deviceLabel(row.userAgent) })),
      200,
    );
  });

  app.openapi(subscribeRoute, async (c) => {
    const result = await registerPushSubscription(
      c.env,
      c.var.user.id,
      c.var.session.id,
      c.req.valid('json'),
      c.req.header('user-agent') ?? null,
    );
    return c.json(result, 200);
  });

  app.openapi(unsubscribeRoute, async (c) => {
    await removePushSubscription(c.env, c.var.user.id, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(testPushRoute, async (c) => {
    return c.json(await sendTestPush(c.env, c.var.user.id), 200);
  });
};
