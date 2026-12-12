import { apiJson, apiVoid } from '$lib/api/json';
import type {
  NotificationDto,
  NotificationPreferencesDto,
  NotificationType,
  PushSubscriptionSummaryDto,
  UpdateNotificationPreferencesInput,
} from '@collab/shared';

const base = '/api/v1';

export interface NotificationPage {
  items: NotificationDto[];
  nextCursor: string | null;
}

export interface NotificationListParams {
  unread?: boolean;
  cursor?: string | null;
  limit?: number;
}

export interface PreferenceUpdate {
  type: NotificationType;
  inApp: boolean;
  push: boolean;
  email: boolean;
}

export const notificationsApi = {
  list(params: NotificationListParams = {}): Promise<NotificationPage> {
    const search = new URLSearchParams({ limit: String(params.limit ?? 50) });
    if (params.unread) search.set('unread', 'true');
    if (params.cursor) search.set('cursor', params.cursor);
    return apiJson<NotificationPage>(`${base}/notifications?${search.toString()}`);
  },
  unreadCount(): Promise<{ count: number }> {
    return apiJson<{ count: number }>(`${base}/notifications/unread-count`);
  },
  markRead(id: string): Promise<void> {
    return apiVoid(`${base}/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
  },
  markAllRead(): Promise<void> {
    return apiVoid(`${base}/notifications/read-all`, { method: 'POST' });
  },
  acknowledge(id: string): Promise<NotificationDto> {
    return apiJson<NotificationDto>(`${base}/notifications/${encodeURIComponent(id)}/ack`, {
      method: 'POST',
    });
  },
  preferences(): Promise<NotificationPreferencesDto> {
    return apiJson<NotificationPreferencesDto>(`${base}/notification-preferences`);
  },
  updatePreferences(
    items: UpdateNotificationPreferencesInput['items'],
  ): Promise<NotificationPreferencesDto> {
    return apiJson<NotificationPreferencesDto>(`${base}/notification-preferences`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    });
  },
  muteProject(projectId: string): Promise<void> {
    return apiVoid(`${base}/projects/${encodeURIComponent(projectId)}/mute`, { method: 'PUT' });
  },
  unmuteProject(projectId: string): Promise<void> {
    return apiVoid(`${base}/projects/${encodeURIComponent(projectId)}/mute`, {
      method: 'DELETE',
    });
  },
  testPush(): Promise<{ sent: number }> {
    return apiJson<{ sent: number }>(`${base}/push/test`, { method: 'POST' });
  },
  subscriptions(): Promise<PushSubscriptionSummaryDto[]> {
    return apiJson<PushSubscriptionSummaryDto[]>(`${base}/push/subscriptions`);
  },
  removeSubscription(id: string): Promise<void> {
    return apiVoid(`${base}/push/subscriptions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
