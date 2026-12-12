import type { NotificationDto } from '@collab/shared';
import { NotificationsStore, setQuietToasts } from '$lib/stores/notifications.svelte';
import type { WsClient } from '$lib/ws/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (payload: never) => void;

function fakeClient(): { client: WsClient; emit: (event: string, payload: unknown) => void } {
  const listeners = new Map<string, Set<Listener>>();
  const client = {
    connect: vi.fn(),
    on(event: string, listener: Listener) {
      const set = listeners.get(event) ?? new Set<Listener>();
      set.add(listener);
      listeners.set(event, set);
      return () => set.delete(listener);
    },
  } as unknown as WsClient;

  return {
    client,
    emit(event, payload) {
      for (const listener of listeners.get(event) ?? []) {
        listener(payload as never);
      }
    },
  };
}

function notification(id: string): NotificationDto {
  return {
    id,
    type: 'reminder.due',
    critical: true,
    projectId: null,
    entityType: 'reminder',
    entityId: `reminder-${id}`,
    actorId: null,
    title: `Reminder ${id}`,
    body: 'You asked to be reminded',
    url: '/me/reminders',
    createdAt: Date.now(),
    readAt: null,
    acknowledgedAt: null,
  };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/notifications/unread-count')) return json({ count: 0 });
      if (url.includes('/notification-preferences')) {
        return json({ items: [], mutedProjectIds: [] });
      }
      return json({ items: [], nextCursor: null });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  Reflect.deleteProperty(navigator, 'setAppBadge');
  Reflect.deleteProperty(navigator, 'clearAppBadge');
});

describe('NotificationsStore live updates', () => {
  it('keeps two tabs consistent and updates the app badge', async () => {
    const setAppBadge = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'setAppBadge', { value: setAppBadge, configurable: true });

    const tabA = fakeClient();
    const tabB = fakeClient();
    const storeA = new NotificationsStore(tabA.client);
    const storeB = new NotificationsStore(tabB.client);
    await Promise.all([storeA.init(), storeB.init()]);

    const created = notification('one');
    tabA.emit('notification.created', { notification: created });
    tabB.emit('notification.created', { notification: created });

    expect(storeA.unreadCount).toBe(1);
    expect(storeB.unreadCount).toBe(1);
    expect(storeA.items[0]?.title).toBe('Reminder one');
    expect(storeB.items[0]?.title).toBe('Reminder one');
    expect(storeA.toast?.id).toBe('one');
    expect(setAppBadge).toHaveBeenCalledWith(1);

    const readAt = Date.now();
    tabA.emit('notification.updated', { notificationId: 'one', readAt });
    tabB.emit('notification.updated', { notificationId: 'one', readAt });

    expect(storeA.unreadCount).toBe(0);
    expect(storeB.unreadCount).toBe(0);
    expect(storeA.items[0]?.readAt).toBe(readAt);
    expect(storeB.items[0]?.readAt).toBe(readAt);
  });

  it('suppresses toasts when quiet toasts are on', async () => {
    setQuietToasts(true);
    const tab = fakeClient();
    const store = new NotificationsStore(tab.client);
    await store.init();

    tab.emit('notification.created', { notification: notification('quiet') });

    expect(store.unreadCount).toBe(1);
    expect(store.toast).toBeNull();
  });
});
