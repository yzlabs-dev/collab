import { apiJson, apiVoid } from '$lib/api/json';
import type {
  ChannelDto,
  CreateChannelInput,
  EditMessageInput,
  MessageDto,
  MessagePage,
  MessageReactionState,
  PollDto,
  SendMessageInput,
  UpdateChannelInput,
  UserSummaryDto,
} from '@collab/shared';

const base = '/api/v1';

export interface MessageHistoryOptions {
  before?: string;
  after?: string;
  around?: string;
  limit?: number;
}

function historyQuery(options: MessageHistoryOptions): string {
  const params = new URLSearchParams();
  if (options.before) params.set('before', options.before);
  if (options.after) params.set('after', options.after);
  if (options.around) params.set('around', options.around);
  if (options.limit) params.set('limit', String(options.limit));
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** REST side of chat: history is the only backfill path (`REALTIME_CHAT` §4). */
export const chatApi = {
  listChannels(projectId?: string): Promise<ChannelDto[]> {
    const params = new URLSearchParams({ includeArchived: 'true' });
    if (projectId) params.set('projectId', projectId);
    return apiJson<ChannelDto[]>(`${base}/channels?${params.toString()}`);
  },
  channel(id: string): Promise<ChannelDto> {
    return apiJson<ChannelDto>(`${base}/channels/${id}`);
  },
  browseChannels(): Promise<ChannelDto[]> {
    return apiJson<ChannelDto[]>(`${base}/channels/browse`);
  },
  createChannel(input: CreateChannelInput): Promise<ChannelDto> {
    return apiJson<ChannelDto>(`${base}/channels`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  joinChannel(id: string): Promise<ChannelDto> {
    return apiJson<ChannelDto>(`${base}/channels/${id}/join`, { method: 'POST' });
  },
  leaveChannel(id: string): Promise<void> {
    return apiVoid(`${base}/channels/${id}/leave`, { method: 'POST' });
  },
  updateChannel(id: string, input: UpdateChannelInput): Promise<ChannelDto> {
    return apiJson<ChannelDto>(`${base}/channels/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  markChannelRead(channelId: string, messageId: string): Promise<void> {
    return apiVoid(`${base}/channels/${channelId}/read`, {
      method: 'POST',
      body: JSON.stringify({ messageId }),
    });
  },
  getOrCreateDm(userId: string): Promise<ChannelDto> {
    return apiJson<ChannelDto>(`${base}/dms`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },
  users(): Promise<UserSummaryDto[]> {
    return apiJson<UserSummaryDto[]>(`${base}/users`);
  },
  messages(channelId: string, options: MessageHistoryOptions = {}): Promise<MessagePage> {
    return apiJson<MessagePage>(`${base}/channels/${channelId}/messages${historyQuery(options)}`);
  },
  sendMessage(channelId: string, input: SendMessageInput): Promise<MessageDto> {
    return apiJson<MessageDto>(`${base}/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  editMessage(messageId: string, input: EditMessageInput): Promise<MessageDto> {
    return apiJson<MessageDto>(`${base}/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  deleteMessage(messageId: string): Promise<void> {
    return apiVoid(`${base}/messages/${messageId}`, { method: 'DELETE' });
  },
  votePoll(pollId: string, optionIds: string[]): Promise<PollDto> {
    return apiJson<PollDto>(`${base}/polls/${encodeURIComponent(pollId)}/votes`, {
      method: 'POST',
      body: JSON.stringify({ optionIds }),
    });
  },
  clearPollVotes(pollId: string): Promise<PollDto> {
    return apiJson<PollDto>(`${base}/polls/${encodeURIComponent(pollId)}/votes`, {
      method: 'DELETE',
    });
  },
  closePoll(pollId: string): Promise<PollDto> {
    return apiJson<PollDto>(`${base}/polls/${encodeURIComponent(pollId)}/close`, {
      method: 'POST',
    });
  },
  setReaction(messageId: string, emoji: string, on: boolean): Promise<MessageReactionState> {
    return apiJson<MessageReactionState>(
      `${base}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
      { method: on ? 'PUT' : 'DELETE' },
    );
  },
};
