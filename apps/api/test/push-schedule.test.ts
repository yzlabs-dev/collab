import type { NotificationDto } from '@collab/shared';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { schedulePush, type PushJob } from '../src/services/notifications/push';

const notification: NotificationDto = {
  id: '01J0000000000000000000000A',
  type: 'mention',
  critical: true,
  projectId: null,
  entityType: 'message',
  entityId: '01J0000000000000000000000B',
  actorId: null,
  title: 'Mention',
  body: 'Body',
  url: '/chat/01J0000000000000000000000C',
  createdAt: 1,
  readAt: null,
  acknowledgedAt: null,
};

const env = {} as Env;

describe('schedulePush active-client decision', () => {
  it('does not enqueue while the user has an active client', async () => {
    const enqueued: PushJob[] = [];
    await schedulePush(
      env,
      { userId: 'user-1', notification },
      {
        hasActiveClient: async () => true,
        enqueue: async (job) => {
          enqueued.push(job);
        },
      },
    );
    expect(enqueued).toEqual([]);
  });

  it('enqueues {notificationId, userId} when all clients are idle or offline', async () => {
    const enqueued: PushJob[] = [];
    await schedulePush(
      env,
      { userId: 'user-1', notification },
      {
        hasActiveClient: async () => false,
        enqueue: async (job) => {
          enqueued.push(job);
        },
      },
    );
    expect(enqueued).toEqual([{ notificationId: notification.id, userId: 'user-1' }]);
  });
});
