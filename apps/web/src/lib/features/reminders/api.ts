import { apiJson, apiVoid } from '$lib/api/json';
import type { CreateReminderInput, ReminderDto } from '@collab/shared';

const base = '/api/v1';

export type ReminderScope = 'pending' | 'past' | 'all';

/** REST side of `/me/reminders`. */
export const remindersApi = {
  async list(scope: ReminderScope = 'pending'): Promise<ReminderDto[]> {
    const body = await apiJson<{ items: ReminderDto[] }>(
      `${base}/reminders?scope=${encodeURIComponent(scope)}`,
    );
    return body.items;
  },
  create(input: CreateReminderInput): Promise<ReminderDto> {
    return apiJson<ReminderDto>(`${base}/reminders`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  cancel(id: string): Promise<void> {
    return apiVoid(`${base}/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  ack(id: string): Promise<ReminderDto> {
    return apiJson<ReminderDto>(`${base}/reminders/${encodeURIComponent(id)}/ack`, {
      method: 'POST',
    });
  },
};
