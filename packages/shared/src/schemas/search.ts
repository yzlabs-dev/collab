import { z } from 'zod';
import { Ulid } from '../ids';
import { UnixMs } from './common';

/** Result types in canonical display order (`API_SPEC.md` §13). */
export const SEARCH_TYPES = ['projects', 'tasks', 'notes', 'documents', 'messages'] as const;

export const SearchType = z.enum(SEARCH_TYPES);
export type SearchType = z.infer<typeof SearchType>;

export function isSearchType(value: string): value is SearchType {
  return (SEARCH_TYPES as readonly string[]).includes(value);
}

/**
 * Highlight delimiters inside a `snippet`. The API HTML-escapes snippet text
 * and wraps matches with these private-use code points; the web client splits
 * on them and renders `<mark>` elements from text nodes, so snippets can never
 * inject markup.
 */
export const SEARCH_HIGHLIGHT_OPEN = '\uE000';
export const SEARCH_HIGHLIGHT_CLOSE = '\uE001';

export const SearchQuery = z.object({
  q: z.string().trim().min(2, 'Search requires at least 2 characters').max(200),
  types: z.array(SearchType).min(1).optional(),
  projectId: Ulid.optional(),
  limit: z.number().int().min(1).max(25).default(10),
});
export type SearchQuery = z.infer<typeof SearchQuery>;

/** One result row, shaped identically for every type so groups stay uniform. */
export const SearchHitDto = z.object({
  type: SearchType,
  id: z.string().min(1),
  title: z.string(),
  /** HTML-escaped text with `SEARCH_HIGHLIGHT_*` delimiters around matches. */
  snippet: z.string(),
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
  folderId: z.string().nullable(),
  channelId: z.string().nullable(),
  channelName: z.string().nullable(),
  updatedAt: UnixMs,
});
export type SearchHitDto = z.infer<typeof SearchHitDto>;

export const SearchGroupDto = z.object({
  type: SearchType,
  items: z.array(SearchHitDto),
});
export type SearchGroupDto = z.infer<typeof SearchGroupDto>;

/** Grouped response for `GET /search`; groups keep the canonical type order. */
export const SearchResponse = z.object({
  q: z.string(),
  groups: z.array(SearchGroupDto),
  total: z.number().int().nonnegative(),
});
export type SearchResponse = z.infer<typeof SearchResponse>;
