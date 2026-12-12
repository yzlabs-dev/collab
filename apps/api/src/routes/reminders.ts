import { CreateReminderInput, ReminderDto, ReminderListDto } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import {
  acknowledgeReminder,
  cancelReminder,
  createReminder,
  listReminders,
  type ReminderScope,
} from '../services/reminders';
import type { RouteRegistrar } from './types';

const ReminderSchema = z.object(ReminderDto.shape).openapi('ReminderDto');
const ReminderListSchema = z.object(ReminderListDto.shape).openapi('ReminderListDto');
const CreateReminderBody = z.object(CreateReminderInput.shape).openapi('CreateReminderInput');
const ReminderParam = z.object({ id: z.string().min(1) });
const ListQuery = z.object({
  scope: z.enum(['pending', 'past', 'all']).default('pending'),
});

const listRoute = createRoute({
  method: 'get',
  path: '/reminders',
  tags: ['reminders'],
  summary: 'List your reminders',
  description:
    'Defaults to pending reminders. `past` returns sent, acknowledged and cancelled reminders so the management page can show history.',
  request: { query: ListQuery },
  responses: {
    200: {
      description: 'Your reminders',
      content: { 'application/json': { schema: ReminderListSchema } },
    },
  },
});

const createRouteDefinition = createRoute({
  method: 'post',
  path: '/reminders',
  tags: ['reminders'],
  summary: 'Create a reminder for yourself',
  request: {
    body: { content: { 'application/json': { schema: CreateReminderBody } }, required: true },
  },
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: ReminderSchema } } },
    422: { description: 'Invalid time or text' },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/reminders/{id}',
  tags: ['reminders'],
  summary: 'Cancel a pending reminder',
  request: { params: ReminderParam },
  responses: {
    204: { description: 'Cancelled' },
    404: { description: 'Not your reminder' },
    409: { description: 'Already sent or cancelled' },
  },
});

const ackRoute = createRoute({
  method: 'post',
  path: '/reminders/{id}/ack',
  tags: ['reminders'],
  summary: 'Mark a reminder done (clears notification escalation)',
  request: { params: ReminderParam },
  responses: {
    200: {
      description: 'Acknowledged',
      content: { 'application/json': { schema: ReminderSchema } },
    },
    404: { description: 'Not your reminder' },
    409: { description: 'Cancelled reminder' },
  },
});

export const registerReminderRoutes: RouteRegistrar = (app) => {
  app.use('/reminders', auth());
  app.use('/reminders/*', auth());

  app.openapi(listRoute, async (c) => {
    const all = await listReminders(
      c.env,
      c.var.user.id,
      c.req.valid('query').scope as ReminderScope,
    );
    return c.json({ items: all }, 200);
  });

  app.openapi(createRouteDefinition, async (c) => {
    return c.json(await createReminder(c.env, c.var.user.id, c.req.valid('json')), 201);
  });

  app.openapi(deleteRoute, async (c) => {
    await cancelReminder(c.env, c.var.user.id, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(ackRoute, async (c) => {
    return c.json(await acknowledgeReminder(c.env, c.var.user.id, c.req.valid('param').id), 200);
  });
};
