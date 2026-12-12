import { apiJson, apiVoid } from '$lib/api/json';
import type {
  ChannelDto,
  ChannelParentType,
  CreateSideChatInput,
  UpdateChannelInput,
} from '@collab/shared';

const base = '/api/v1';

/** REST helpers for side chats (`REALTIME_CHAT.md` §8). */
export const sideChatsApi = {
  /** Side chats for one parent, including archived ones; the API has no parent filter. */
  async listForParent(parentType: ChannelParentType, parentId: string): Promise<ChannelDto[]> {
    const params = new URLSearchParams({ kind: 'side', includeArchived: 'true' });
    const items = await apiJson<ChannelDto[]>(`${base}/channels?${params.toString()}`);
    return items.filter(
      (channel) => channel.parentType === parentType && channel.parentId === parentId,
    );
  },
  create(input: CreateSideChatInput): Promise<ChannelDto> {
    return apiJson<ChannelDto>(`${base}/side-chats`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  update(id: string, input: UpdateChannelInput): Promise<ChannelDto> {
    return apiJson<ChannelDto>(`${base}/channels/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  remove(id: string): Promise<void> {
    return apiVoid(`${base}/channels/${id}`, { method: 'DELETE' });
  },
};
