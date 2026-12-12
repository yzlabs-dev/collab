import {
  AppError,
  NotificationDto,
  NotificationListQuery,
  NotificationPreferencesDto,
  NotificationUnreadCountDto,
  UpdateNotificationPreferencesInput,
  pageSchema,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import {
  acknowledgeNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notificationPreferencesFor,
  setProjectMute,
  unreadNotificationCount,
  updateNotificationPreferences,
} from '../services/notifications/api';
import type { RouteRegistrar } from './types';

const NotificationSchema = z.object(NotificationDto.shape).openapi('NotificationDto');
const NotificationPage = z.object(pageSchema(NotificationSchema).shape).openapi('NotificationPage');
const PreferenceSchema = z
  .object(NotificationPreferencesDto.shape)
  .openapi('NotificationPreferences');
const UnreadCountSchema = z.object(NotificationUnreadCountDto.shape).openapi('UnreadCount');
const UpdatePreferencesBody = z
  .object(UpdateNotificationPreferencesInput.shape)
  .openapi('UpdateNotificationPreferencesInput');

const IdParam = z.object({ id: z.string().min(1) });
const RawListQuery = z.object({
  limit: z.string().optional(),
  cursor: z.string().optional(),
  unread: z.enum(['true', 'false']).optional(),
});

function parseListQuery(raw: z.infer<typeof RawListQuery>): NotificationListQuery {
  const parsed = NotificationListQuery.safeParse(raw);
  if (!parsed.success) {
    throw new AppError('validation_failed', 'Invalid notification query', {
      issues: parsed.error.issues,
    });
  }
  return parsed.data;
}

const listRoute = createRoute({
  method: 'get',
  path: '/notifications',
  tags: ['notifications'],
  summary: 'List the actor’s notifications, newest first',
  request: { query: RawListQuery },
  responses: {
    200: {
      description: 'Notifications owned by the actor',
      content: { 'application/json': { schema: NotificationPage } },
    },
  },
});

const unreadCountRoute = createRoute({
  method: 'get',
  path: '/notifications/unread-count',
  tags: ['notifications'],
  summary: 'Badge count (muted projects excluded)',
  responses: {
    200: {
      description: 'Unread count',
      content: { 'application/json': { schema: UnreadCountSchema } },
    },
  },
});

const readRoute = createRoute({
  method: 'post',
  path: '/notifications/{id}/read',
  tags: ['notifications'],
  summary: 'Mark one notification read',
  request: { params: IdParam },
  responses: {
    204: { description: 'Marked read' },
    404: { description: 'Not found or not owned by the actor' },
  },
});

const readAllRoute = createRoute({
  method: 'post',
  path: '/notifications/read-all',
  tags: ['notifications'],
  summary: 'Mark every unread notification read',
  responses: { 204: { description: 'Marked read' } },
});

const ackRoute = createRoute({
  method: 'post',
  path: '/notifications/{id}/ack',
  tags: ['notifications'],
  summary: 'Acknowledge a notification (sets read too)',
  request: { params: IdParam },
  responses: {
    200: {
      description: 'Acknowledged notification',
      content: { 'application/json': { schema: NotificationSchema } },
    },
    404: { description: 'Not found or not owned by the actor' },
  },
});

const prefsRoute = createRoute({
  method: 'get',
  path: '/notification-preferences',
  tags: ['notifications'],
  summary: 'Effective preferences for every notification type',
  responses: {
    200: {
      description: 'Preferences with defaults filled in and muted projects',
      content: { 'application/json': { schema: PreferenceSchema } },
    },
  },
});

const updatePrefsRoute = createRoute({
  method: 'put',
  path: '/notification-preferences',
  tags: ['notifications'],
  summary: 'Update notification preferences',
  request: {
    body: { content: { 'application/json': { schema: UpdatePreferencesBody } }, required: true },
  },
  responses: {
    200: {
      description: 'Updated effective preferences',
      content: { 'application/json': { schema: PreferenceSchema } },
    },
    422: { description: 'Unknown notification type or invalid value' },
  },
});

const muteRoute = createRoute({
  method: 'put',
  path: '/projects/{id}/mute',
  tags: ['notifications'],
  summary: 'Mute a project’s notifications',
  request: { params: IdParam },
  responses: {
    204: { description: 'Muted' },
    404: { description: 'Project not found or not accessible' },
  },
});

const unmuteRoute = createRoute({
  method: 'delete',
  path: '/projects/{id}/mute',
  tags: ['notifications'],
  summary: 'Unmute a project',
  request: { params: IdParam },
  responses: {
    204: { description: 'Unmuted' },
    404: { description: 'Project not found or not accessible' },
  },
});

export const registerNotificationRoutes: RouteRegistrar = (app) => {
  app.use('/notifications', auth());
  app.use('/notifications/*', auth());
  app.use('/notification-preferences', auth());
  app.use('/projects/:id/mute', auth());

  app.openapi(listRoute, async (c) => {
    const page = await listNotifications(
      c.env,
      c.var.user.id,
      parseListQuery(c.req.valid('query')),
    );
    return c.json(page, 200);
  });

  app.openapi(unreadCountRoute, async (c) => {
    return c.json({ count: await unreadNotificationCount(c.env, c.var.user.id) }, 200);
  });

  app.openapi(readRoute, async (c) => {
    await markNotificationRead(c.env, c.var.user.id, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(readAllRoute, async (c) => {
    await markAllNotificationsRead(c.env, c.var.user.id);
    return c.body(null, 204);
  });

  app.openapi(ackRoute, async (c) => {
    const notification = await acknowledgeNotification(
      c.env,
      c.var.user.id,
      c.req.valid('param').id,
    );
    return c.json(notification, 200);
  });

  app.openapi(prefsRoute, async (c) => {
    return c.json(await notificationPreferencesFor(c.env, c.var.user.id), 200);
  });

  app.openapi(updatePrefsRoute, async (c) => {
    const updated = await updateNotificationPreferences(c.env, c.var.user.id, c.req.valid('json'));
    return c.json(updated, 200);
  });

  app.openapi(muteRoute, async (c) => {
    await setProjectMute(c.env, c.var.user, c.req.valid('param').id, true);
    return c.body(null, 204);
  });

  app.openapi(unmuteRoute, async (c) => {
    await setProjectMute(c.env, c.var.user, c.req.valid('param').id, false);
    return c.body(null, 204);
  });
};
