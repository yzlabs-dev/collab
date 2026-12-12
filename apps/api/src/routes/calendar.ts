import {
  AppError,
  CalendarEventDto,
  CalendarQuery,
  CalendarRangeDto,
  CreateEventInput,
  RespondToEventInput,
  UpdateEventInput,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import {
  cancelEvent,
  createEvent,
  deleteEvent,
  getCalendarRange,
  getEvent,
  respondToEvent,
  updateEvent,
} from '../services/calendar';
import type { RouteRegistrar } from './types';

const CalendarEventSchema = z.object(CalendarEventDto.shape).openapi('CalendarEventDto');
const CalendarRangeSchema = z.object(CalendarRangeDto.shape).openapi('CalendarRangeDto');
const CreateEventBody = z.object(CreateEventInput.shape).openapi('CreateEventInput');
const UpdateEventBody = z.object(UpdateEventInput.shape).openapi('UpdateEventInput');
const RespondToEventBody = z.object(RespondToEventInput.shape).openapi('RespondToEventInput');
const IdParam = z.object({ id: z.string().min(1) });

const RawCalendarQuery = z.object({
  from: z.string().regex(/^\d+$/, 'Expected Unix milliseconds'),
  to: z.string().regex(/^\d+$/, 'Expected Unix milliseconds'),
  projectId: z.string().optional(),
  include: z.string().optional(),
});

function parseCalendarQuery(raw: z.infer<typeof RawCalendarQuery>): CalendarQuery {
  const include = raw.include
    ?.split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  try {
    return CalendarQuery.parse({
      from: Number(raw.from),
      to: Number(raw.to),
      projectId: raw.projectId,
      include: include && include.length > 0 ? include : undefined,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('validation_failed', 'Invalid calendar query', {
      issues: error instanceof z.ZodError ? error.issues : undefined,
    });
  }
}

const rangeRoute = createRoute({
  method: 'get',
  path: '/calendar',
  tags: ['calendar'],
  summary: 'Events and overlays in a range (max 62 days)',
  request: { query: RawCalendarQuery },
  responses: {
    200: {
      description: 'Events the actor can read plus due-date overlays',
      content: { 'application/json': { schema: CalendarRangeSchema } },
    },
    422: { description: 'Invalid or oversized range' },
  },
});

const createEventRoute = createRoute({
  method: 'post',
  path: '/calendar/events',
  tags: ['calendar'],
  summary: 'Create a personal or project event',
  request: { body: { content: { 'application/json': { schema: CreateEventBody } } } },
  responses: {
    201: {
      description: 'Created',
      content: { 'application/json': { schema: CalendarEventSchema } },
    },
  },
});

const getEventRoute = createRoute({
  method: 'get',
  path: '/calendar/events/{id}',
  tags: ['calendar'],
  summary: 'Get an event with attendees and reminders',
  request: { params: IdParam },
  responses: {
    200: {
      description: 'Event',
      content: { 'application/json': { schema: CalendarEventSchema } },
    },
  },
});

const updateEventRoute = createRoute({
  method: 'patch',
  path: '/calendar/events/{id}',
  tags: ['calendar'],
  summary: 'Update an event with optimistic versioning',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: UpdateEventBody } } },
  },
  responses: {
    200: {
      description: 'Updated',
      content: { 'application/json': { schema: CalendarEventSchema } },
    },
  },
});

const cancelEventRoute = createRoute({
  method: 'post',
  path: '/calendar/events/{id}/cancel',
  tags: ['calendar'],
  summary: 'Cancel an event and notify attendees',
  request: { params: IdParam },
  responses: {
    200: {
      description: 'Cancelled',
      content: { 'application/json': { schema: CalendarEventSchema } },
    },
  },
});

const deleteEventRoute = createRoute({
  method: 'delete',
  path: '/calendar/events/{id}',
  tags: ['calendar'],
  summary: 'Soft delete an event without notifying',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' } },
});

const respondRoute = createRoute({
  method: 'put',
  path: '/calendar/events/{id}/response',
  tags: ['calendar'],
  summary: 'Set the current attendee’s response',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: RespondToEventBody } } },
  },
  responses: {
    200: {
      description: 'Updated event',
      content: { 'application/json': { schema: CalendarEventSchema } },
    },
  },
});

export const registerCalendarRoutes: RouteRegistrar = (app) => {
  app.use('/calendar', auth());
  app.use('/calendar/*', auth());

  app.openapi(rangeRoute, async (c) => {
    const query = parseCalendarQuery(c.req.valid('query'));
    return c.json(await getCalendarRange(c.env, c.var.user, query), 200);
  });

  app.openapi(createEventRoute, async (c) => {
    return c.json(await createEvent(c.env, c.executionCtx, c.var.user, c.req.valid('json')), 201);
  });

  app.openapi(getEventRoute, async (c) => {
    return c.json(await getEvent(c.env, c.var.user, c.req.valid('param').id), 200);
  });

  app.openapi(updateEventRoute, async (c) => {
    return c.json(
      await updateEvent(
        c.env,
        c.executionCtx,
        c.var.user,
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    );
  });

  app.openapi(cancelEventRoute, async (c) => {
    return c.json(
      await cancelEvent(c.env, c.executionCtx, c.var.user, c.req.valid('param').id),
      200,
    );
  });

  app.openapi(deleteEventRoute, async (c) => {
    await deleteEvent(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(respondRoute, async (c) => {
    return c.json(
      await respondToEvent(
        c.env,
        c.var.user,
        c.req.valid('param').id,
        c.req.valid('json').response,
      ),
      200,
    );
  });
};
