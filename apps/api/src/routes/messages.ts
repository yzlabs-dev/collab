import {
  EditMessageInput,
  MessageDto,
  MessageHistoryQuery,
  MessagePage,
  MessageReactionState,
  ReactionEmoji,
  SendMessageInput,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { rateLimits } from '../middleware/rateLimit';
import {
  deleteMessage,
  editMessage,
  listMessages,
  sendMessage,
  setReaction,
} from '../services/messages';
import type { RouteRegistrar } from './types';

const MessageSchema = z.object(MessageDto.shape).openapi('MessageDto');
const MessagePageSchema = z.object(MessagePage.shape).openapi('MessagePage');
const ReactionStateSchema = z.object(MessageReactionState.shape).openapi('MessageReactionState');
const SendMessageBody = z.object(SendMessageInput.shape).openapi('SendMessageInput');
const EditMessageBody = z.object(EditMessageInput.shape).openapi('EditMessageInput');
const ChannelIdParam = z.object({ id: z.string().min(1) });
const MessageIdParam = z.object({ id: z.string().min(1) });
const ReactionParam = z.object({
  id: z.string().min(1),
  emoji: ReactionEmoji,
});

const RawHistoryQuery = z.object({
  before: z.string().optional(),
  after: z.string().optional(),
  around: z.string().optional(),
  limit: z.string().optional(),
});

const historyRoute = createRoute({
  method: 'get',
  path: '/channels/{id}/messages',
  tags: ['messages'],
  summary: 'Channel message history, ascending by id',
  description: 'Use at most one of `before`, `after` or `around`. Defaults to the newest page.',
  request: { params: ChannelIdParam, query: RawHistoryQuery },
  responses: {
    200: {
      description: 'Messages',
      content: { 'application/json': { schema: MessagePageSchema } },
    },
    404: { description: 'Channel not found or not a member' },
  },
});

const sendRoute = createRoute({
  method: 'post',
  path: '/channels/{id}/messages',
  tags: ['messages'],
  summary: 'Send a message (REST fallback for message.send)',
  request: {
    params: ChannelIdParam,
    body: { content: { 'application/json': { schema: SendMessageBody } }, required: true },
  },
  responses: {
    201: {
      description: 'Created',
      content: { 'application/json': { schema: MessageSchema } },
    },
    200: {
      description: 'Duplicate clientMsgId: the original message',
      content: { 'application/json': { schema: MessageSchema } },
    },
    404: { description: 'Channel not found or not a member' },
    409: { description: 'Channel or project archived' },
    429: { description: 'Rate limited' },
  },
});

const editRoute = createRoute({
  method: 'patch',
  path: '/messages/{id}',
  tags: ['messages'],
  summary: 'Edit a message (author only)',
  request: {
    params: MessageIdParam,
    body: { content: { 'application/json': { schema: EditMessageBody } }, required: true },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: MessageSchema } } },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/messages/{id}',
  tags: ['messages'],
  summary: 'Soft delete a message (author or non-DM admin)',
  request: { params: MessageIdParam },
  responses: { 204: { description: 'Deleted' } },
});

const reactionRoute = createRoute({
  method: 'put',
  path: '/messages/{id}/reactions/{emoji}',
  tags: ['messages'],
  summary: 'Add an emoji reaction (idempotent)',
  request: { params: ReactionParam },
  responses: {
    200: {
      description: 'Full reaction set',
      content: { 'application/json': { schema: ReactionStateSchema } },
    },
  },
});

const removeReactionRoute = createRoute({
  method: 'delete',
  path: '/messages/{id}/reactions/{emoji}',
  tags: ['messages'],
  summary: 'Remove an emoji reaction (idempotent)',
  request: { params: ReactionParam },
  responses: {
    200: {
      description: 'Full reaction set',
      content: { 'application/json': { schema: ReactionStateSchema } },
    },
  },
});

function parseHistoryQuery(raw: z.infer<typeof RawHistoryQuery>): MessageHistoryQuery {
  return MessageHistoryQuery.parse({
    before: raw.before,
    after: raw.after,
    around: raw.around,
    limit: raw.limit,
  });
}

export const registerMessageRoutes: RouteRegistrar = (app) => {
  app.use('/messages', auth());
  app.use('/messages/*', auth());
  app.on('POST', '/channels/:id/messages', rateLimits.messages);

  app.openapi(historyRoute, async (c) => {
    const query = parseHistoryQuery(c.req.valid('query'));
    return c.json(await listMessages(c.env, c.var.user, c.req.valid('param').id, query), 200);
  });

  app.openapi(sendRoute, async (c) => {
    const { message, created } = await sendMessage(
      c.env,
      c.var.user,
      c.req.valid('param').id,
      c.req.valid('json'),
    );
    return c.json(message, created ? 201 : 200);
  });

  app.openapi(editRoute, async (c) => {
    return c.json(
      await editMessage(c.env, c.var.user, c.req.valid('param').id, c.req.valid('json')),
      200,
    );
  });

  app.openapi(deleteRoute, async (c) => {
    await deleteMessage(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });

  app.openapi(reactionRoute, async (c) => {
    const { id, emoji } = c.req.valid('param');
    return c.json(await setReaction(c.env, c.var.user, id, emoji, true), 200);
  });

  app.openapi(removeReactionRoute, async (c) => {
    const { id, emoji } = c.req.valid('param');
    return c.json(await setReaction(c.env, c.var.user, id, emoji, false), 200);
  });
};
