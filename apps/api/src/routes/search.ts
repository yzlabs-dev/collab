import { SEARCH_TYPES, SearchQuery, SearchResponse } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { search } from '../services/search';
import type { RouteRegistrar } from './types';

const SearchResponseSchema = z.object(SearchResponse.shape).openapi('SearchResponse');

const RawSearchQuery = z.object({
  q: z.string().optional(),
  // `types=notes,tasks` is canonical; repeated `types=…` is also accepted.
  types: z.union([z.string(), z.array(z.string())]).optional(),
  projectId: z.string().optional(),
  limit: z.string().optional(),
});

function parseSearchQuery(raw: z.infer<typeof RawSearchQuery>): SearchQuery {
  const rawTypes =
    raw.types === undefined ? [] : Array.isArray(raw.types) ? raw.types : [raw.types];
  const types = rawTypes
    .flatMap((value) => value.split(','))
    .map((type) => type.trim())
    .filter(Boolean);
  return SearchQuery.parse({
    q: raw.q,
    types: types.length > 0 ? [...new Set(types)] : undefined,
    projectId: raw.projectId,
    limit: raw.limit === undefined ? undefined : Number(raw.limit),
  });
}

const searchRoute = createRoute({
  method: 'get',
  path: '/search',
  tags: ['search'],
  summary: 'Grouped global search',
  description:
    'Searches accessible projects, tasks, notes, documents and messages. ' +
    `\`types\` is a comma-separated subset of ${SEARCH_TYPES.join(', ')}. ` +
    'Results are permission-filtered and ordered by most recently updated. ' +
    'Snippets are HTML-escaped with private-use highlight markers.',
  request: { query: RawSearchQuery },
  responses: {
    200: {
      description: 'Grouped results',
      content: { 'application/json': { schema: SearchResponseSchema } },
    },
    401: { description: 'Unauthorized' },
    422: { description: 'Invalid query' },
    429: { description: 'Rate limited' },
  },
});

export const registerSearchRoutes: RouteRegistrar = (app) => {
  app.use('/search', auth());

  app.openapi(searchRoute, async (c) => {
    return c.json(await search(c.env, c.var.user, parseSearchQuery(c.req.valid('query'))), 200);
  });
};
