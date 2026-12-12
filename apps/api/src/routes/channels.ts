import {
  ChannelDto,
  ChannelKind,
  CreateChannelInput,
  CreateDmInput,
  CreateSideChatInput,
  Ulid,
  UpdateChannelInput,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import {
  browseWorkspaceChannels,
  createChannel,
  createSideChat,
  deleteChannel,
  getChannel,
  getOrCreateDm,
  joinChannel,
  leaveChannel,
  listChannelsForUser,
  updateChannel,
} from '../services/channels';
import { markChannelRead } from '../services/readState';
import type { RouteRegistrar } from './types';

const ChannelSchema = z.object(ChannelDto.shape).openapi('ChannelDto');
const CreateChannelBody = z.object(CreateChannelInput.shape).openapi('CreateChannelInput');
const UpdateChannelBody = z.object(UpdateChannelInput.shape).openapi('UpdateChannelInput');
const CreateDmBody = z.object(CreateDmInput.shape).openapi('CreateDmInput');
const CreateSideChatBody = z.object(CreateSideChatInput.shape).openapi('CreateSideChatInput');
const IdParam = z.object({ id: z.string().min(1) });
const MarkReadBody = z.object({ messageId: Ulid }).openapi('MarkChannelReadInput');

const ListQuery = z.object({
  kind: ChannelKind.optional(),
  projectId: z.string().optional(),
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

const listRoute = createRoute({
  method: 'get',
  path: '/channels',
  tags: ['channels'],
  summary: 'Channels the actor belongs to, with unread and mention counts',
  request: { query: ListQuery },
  responses: {
    200: {
      description: 'Channels',
      content: { 'application/json': { schema: z.array(ChannelSchema) } },
    },
  },
});

const browseRoute = createRoute({
  method: 'get',
  path: '/channels/browse',
  tags: ['channels'],
  summary: 'Joinable workspace channels',
  responses: {
    200: {
      description: 'Workspace channels the actor has not joined',
      content: { 'application/json': { schema: z.array(ChannelSchema) } },
    },
  },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/channels',
  tags: ['channels'],
  summary: 'Create a workspace or project channel',
  request: { body: { content: { 'application/json': { schema: CreateChannelBody } } } },
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: ChannelSchema } } },
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/channels/{id}',
  tags: ['channels'],
  summary: 'Get a channel the actor belongs to',
  request: { params: IdParam },
  responses: {
    200: { description: 'Channel', content: { 'application/json': { schema: ChannelSchema } } },
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/channels/{id}',
  tags: ['channels'],
  summary: 'Rename, change the topic, archive or unarchive',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: UpdateChannelBody } } },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: ChannelSchema } } },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/channels/{id}',
  tags: ['channels'],
  summary: 'Soft delete a channel',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' } },
});

const joinRoute = createRoute({
  method: 'post',
  path: '/channels/{id}/join',
  tags: ['channels'],
  summary: 'Join a workspace channel',
  request: { params: IdParam },
  responses: {
    200: { description: 'Joined', content: { 'application/json': { schema: ChannelSchema } } },
  },
});

const leaveRoute = createRoute({
  method: 'post',
  path: '/channels/{id}/leave',
  tags: ['channels'],
  summary: 'Leave a workspace channel (not #general)',
  request: { params: IdParam },
  responses: { 204: { description: 'Left' } },
});

const readRoute = createRoute({
  method: 'post',
  path: '/channels/{id}/read',
  tags: ['channels'],
  summary: 'Advance the read pointer monotonically',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: MarkReadBody } } },
  },
  responses: { 204: { description: 'Read pointer updated or already newer' } },
});

const dmRoute = createRoute({
  method: 'post',
  path: '/dms',
  tags: ['channels'],
  summary: 'Get or create a DM with another user',
  request: { body: { content: { 'application/json': { schema: CreateDmBody } } } },
  responses: {
    200: { description: 'DM channel', content: { 'application/json': { schema: ChannelSchema } } },
  },
});

const sideChatRoute = createRoute({
  method: 'post',
  path: '/side-chats',
  tags: ['channels'],
  summary: 'Start a side chat from a readable task or milestone',
  request: { body: { content: { 'application/json': { schema: CreateSideChatBody } } } },
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: ChannelSchema } } },
  },
});

export const registerChannelRoutes: RouteRegistrar = (app) => {
  app.use('/channels', auth());
  app.use('/channels/*', auth());
  app.use('/dms', auth());
  app.use('/side-chats', auth());

  app.openapi(listRoute, async (c) => {
    const query = c.req.valid('query');
    return c.json(
      await listChannelsForUser(c.env, c.var.user, {
        kind: query.kind,
        projectId: query.projectId,
        includeArchived: query.includeArchived,
      }),
      200,
    );
  });

  app.openapi(browseRoute, async (c) => {
    return c.json(await browseWorkspaceChannels(c.env, c.var.user), 200);
  });

  app.openapi(createRouteDef, async (c) => {
    return c.json(await createChannel(c.env, c.executionCtx, c.var.user, c.req.valid('json')), 201);
  });

  app.openapi(getRoute, async (c) => {
    return c.json(await getChannel(c.env, c.var.user, c.req.valid('param').id), 200);
  });

  app.openapi(updateRoute, async (c) => {
    return c.json(
      await updateChannel(c.env, c.var.user, c.req.valid('param').id, c.req.valid('json')),
      200,
    );
  });

  app.openapi(deleteRoute, async (c) => {
    await deleteChannel(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(joinRoute, async (c) => {
    return c.json(await joinChannel(c.env, c.var.user, c.req.valid('param').id), 200);
  });

  app.openapi(leaveRoute, async (c) => {
    await leaveChannel(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(readRoute, async (c) => {
    await markChannelRead(
      c.env,
      c.var.user,
      c.req.valid('param').id,
      c.req.valid('json').messageId,
    );
    return c.body(null, 204);
  });

  app.openapi(dmRoute, async (c) => {
    return c.json(await getOrCreateDm(c.env, c.var.user, c.req.valid('json').userId), 200);
  });

  app.openapi(sideChatRoute, async (c) => {
    return c.json(await createSideChat(c.env, c.var.user, c.req.valid('json')), 201);
  });
};
