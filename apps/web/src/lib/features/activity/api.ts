import { apiJson } from '$lib/api/json';
import type { ActivityItemDto } from '@collab/shared';

export interface ActivityPage {
  items: ActivityItemDto[];
  nextCursor: string | null;
}

export interface ActivityQuery {
  scope: 'project' | 'personal';
  projectId?: string;
  cursor?: string | null;
  limit?: number;
}

export function loadActivity(query: ActivityQuery): Promise<ActivityPage> {
  const params = new URLSearchParams();
  if (query.cursor) params.set('cursor', query.cursor);
  params.set('limit', String(query.limit ?? 20));
  const base = '/api/v1';
  const path =
    query.scope === 'project' && query.projectId
      ? `${base}/projects/${query.projectId}/activity`
      : `${base}/activity`;
  return apiJson<ActivityPage>(`${path}?${params.toString()}`);
}
