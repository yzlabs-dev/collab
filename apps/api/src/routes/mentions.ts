import {
  MentionResolvedDto,
  MentionResolveInput,
  MentionSearchResponse,
  MENTION_SEARCH_TYPES,
  type MentionSearchQuery,
  type MentionSearchType,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { resolveMentions, searchMentions } from '../services/mentions';
import type { RouteRegistrar } from './types';

const MentionResolvedSchema = z.object(MentionResolvedDto.shape).openapi('MentionResolvedDto');
const ResolveBody = z.object(MentionResolveInput.shape).openapi('MentionResolveInput');
const SearchResponseSchema = z.object(MentionSearchResponse.shape).openapi('MentionSearchResponse');

const RawSearchQuery = z.object({
  q: z.string().optional(),
  channelId: z.string().min(1),
  // `types=tasks,notes` is canonical; repeated `types=…` is also accepted.
  types: z.union([z.string(), z.array(z.string())]).optional(),
});

function parseSearchQuery(raw: z.infer<typeof RawSearchQuery>): MentionSearchQuery {
  const rawTypes =
    raw.types === undefined ? [] : Array.isArray(raw.types) ? raw.types : [raw.types];
  const types = rawTypes
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value): value is MentionSearchType =>
      (MENTION_SEARCH_TYPES as readonly string[]).includes(value),
    );
  return {
    q: raw.q?.trim() ?? '',
    channelId: raw.channelId,
    ...(types.length > 0 ? { types: [...new Set(types)] } : {}),
  };
}

const resolveRoute = createRoute({
  method: 'post',
  path: '/mentions/resolve',
  tags: ['mentions'],
  summary: 'Resolve mention labels for the viewer (batch, max 100)',
  description:
    'Applies the viewer permission rules. Items the viewer cannot read return ' +
    '`accessible: false` with no label or URL (`AUTH_AND_PERMISSIONS.md` §9).',
  request: {
    body: { content: { 'application/json': { schema: ResolveBody } } },
  },
  responses: {
    200: {
      description: 'Resolved mentions in request order',
      content: { 'application/json': { schema: z.array(MentionResolvedSchema) } },
    },
    401: { description: 'Unauthorized' },
    422: { description: 'Invalid input' },
  },
});

const searchRoute = createRoute({
  method: 'get',
  path: '/mentions/search',
  tags: ['mentions'],
  summary: 'Autocomplete candidates valid for a channel',
  description:
    'Returns active channel members first, then readable items grouped by type. ' +
    'Every candidate passes the same validation rules used at send time. ' +
    `\`types\` is a comma-separated subset of ${MENTION_SEARCH_TYPES.join(', ')}.`,
  request: { query: RawSearchQuery },
  responses: {
    200: {
      description: 'Candidates',
      content: { 'application/json': { schema: SearchResponseSchema } },
    },
    401: { description: 'Unauthorized' },
    404: { description: 'Channel not found' },
    422: { description: 'Invalid query' },
  },
});

export const registerMentionRoutes: RouteRegistrar = (app) => {
  app.use('/mentions/*', auth());

  app.openapi(resolveRoute, async (c) => {
    return c.json(await resolveMentions(c.env, c.var.user, c.req.valid('json').items), 200);
  });

  app.openapi(searchRoute, async (c) => {
    return c.json(
      await searchMentions(c.env, c.var.user, parseSearchQuery(c.req.valid('query'))),
      200,
    );
  });
};
