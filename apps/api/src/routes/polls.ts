import { PollDto, VotePollInput } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { clearVotes, closePoll, voteOnPoll } from '../services/polls';
import type { RouteRegistrar } from './types';

const PollSchema = z.object(PollDto.shape).openapi('PollDto');
const VoteBody = z.object(VotePollInput.shape).openapi('VotePollInput');
const PollParam = z.object({ id: z.string().min(1) });

const voteRoute = createRoute({
  method: 'post',
  path: '/polls/{id}/votes',
  tags: ['polls'],
  summary: 'Replace your votes on a poll',
  description:
    'Single-choice polls reject more than one option. Closed or expired polls return 409 `poll_closed`.',
  request: {
    params: PollParam,
    body: { content: { 'application/json': { schema: VoteBody } }, required: true },
  },
  responses: {
    200: { description: 'Updated poll', content: { 'application/json': { schema: PollSchema } } },
    404: { description: 'Poll not found or not a channel member' },
    409: { description: 'Poll closed, channel or project archived' },
    422: { description: 'Unknown option or more than one choice in a single-choice poll' },
  },
});

const clearRoute = createRoute({
  method: 'delete',
  path: '/polls/{id}/votes',
  tags: ['polls'],
  summary: 'Clear your votes on a poll',
  request: { params: PollParam },
  responses: {
    200: { description: 'Updated poll', content: { 'application/json': { schema: PollSchema } } },
    404: { description: 'Poll not found or not a channel member' },
    409: { description: 'Poll closed' },
  },
});

const closeRoute = createRoute({
  method: 'post',
  path: '/polls/{id}/close',
  tags: ['polls'],
  summary: 'Close a poll (creator or admin)',
  request: { params: PollParam },
  responses: {
    200: { description: 'Closed poll', content: { 'application/json': { schema: PollSchema } } },
    403: { description: 'Not the poll creator and not an admin' },
    404: { description: 'Poll not found or not a channel member' },
  },
});

export const registerPollRoutes: RouteRegistrar = (app) => {
  app.use('/polls/*', auth());

  app.openapi(voteRoute, async (c) => {
    const { optionIds } = c.req.valid('json');
    return c.json(await voteOnPoll(c.env, c.var.user, c.req.valid('param').id, optionIds), 200);
  });

  app.openapi(clearRoute, async (c) => {
    return c.json(await clearVotes(c.env, c.var.user, c.req.valid('param').id), 200);
  });

  app.openapi(closeRoute, async (c) => {
    return c.json(await closePoll(c.env, c.var.user, c.req.valid('param').id), 200);
  });
};
