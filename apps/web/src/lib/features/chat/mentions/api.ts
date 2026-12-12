import type {
  MentionCandidateDto,
  MentionResolvedDto,
  MentionSearchResponse,
  MentionToken,
  MentionType,
} from '@collab/shared';
import { apiJson } from '$lib/api/json';

const base = '/api/v1';

export interface MentionSearchOptions {
  q: string;
  channelId: string;
  types?: readonly MentionType[];
}

/** REST side of mentions: batch label resolution and channel autocomplete. */
export const mentionsApi = {
  resolve(items: readonly { type: MentionType; id: string }[]): Promise<MentionResolvedDto[]> {
    return apiJson<MentionResolvedDto[]>(`${base}/mentions/resolve`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },
  async search(options: MentionSearchOptions): Promise<MentionSearchResponse> {
    const params = new URLSearchParams({ q: options.q, channelId: options.channelId });
    if (options.types && options.types.length > 0) params.set('types', options.types.join(','));
    return apiJson<MentionSearchResponse>(`${base}/mentions/search?${params.toString()}`);
  },
};

export type { MentionCandidateDto, MentionToken };
