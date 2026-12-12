import { CommandResultSchema } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { rateLimits } from '../middleware/rateLimit';
import { executeCommand } from '../services/commands';
import type { RouteRegistrar } from './types';

const CommandParams = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(32),
});
const CommandBody = z.object({
  rawArgs: z.string().max(2000).default(''),
  clientMsgId: z.string().min(1).max(64),
});

const CommandResult = CommandResultSchema;

const runRoute = createRoute({
  method: 'post',
  path: '/channels/{id}/commands/{name}',
  tags: ['commands'],
  summary: 'Run a slash command in a channel',
  description:
    'The server re-parses the raw arguments, checks channel membership and availability, and enforces the message rate limit. Invalid input returns an ephemeral result and never posts.',
  request: {
    params: CommandParams,
    body: { content: { 'application/json': { schema: CommandBody } }, required: true },
  },
  responses: {
    200: {
      description: 'Command result',
      content: { 'application/json': { schema: CommandResult } },
    },
    404: { description: 'Channel not found or not a member' },
    409: { description: 'Channel or project archived' },
    429: { description: 'Rate limited' },
  },
});

export const registerCommandRoutes: RouteRegistrar = (app) => {
  app.on('POST', '/channels/:id/commands/:name', rateLimits.messages);

  app.openapi(runRoute, async (c) => {
    const { id, name } = c.req.valid('param');
    const { rawArgs, clientMsgId } = c.req.valid('json');
    return c.json(
      await executeCommand(c.env, c.var.user, id, name, rawArgs, clientMsgId, {
        skipRateLimit: true,
        executionCtx: c.executionCtx,
      }),
      200,
    );
  });
};
