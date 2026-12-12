import { apiJson } from '$lib/api/json';
import type { SearchResponse, SearchType } from '@collab/shared';

const base = '/api/v1';

export interface SearchFilters {
  q: string;
  types?: SearchType[];
  projectId?: string;
  limit?: number;
}

export function searchPath(filters: SearchFilters): string {
  const params = new URLSearchParams({ q: filters.q });
  if (filters.types) params.set('types', filters.types.join(','));
  if (filters.projectId) params.set('projectId', filters.projectId);
  if (filters.limit) params.set('limit', String(filters.limit));
  return `${base}/search?${params.toString()}`;
}

export const searchApi = {
  search(filters: SearchFilters): Promise<SearchResponse> {
    return apiJson<SearchResponse>(searchPath(filters));
  },
};
