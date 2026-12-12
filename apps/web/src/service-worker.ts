/// <reference types="@sveltejs/kit" />

/**
 * Push handling. T070 extends this file with PWA caching and install support.
 * The service worker never caches API responses (`AGENTS.md`).
 */

interface PushPayload {
  v: 1;
  id: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  type: string;
}

interface PushEventLike extends Event {
  data: PushMessageData | null;
  waitUntil(promise: Promise<unknown>): void;
}

interface NotificationClickEventLike extends Event {
  notification: Notification;
  waitUntil(promise: Promise<unknown>): void;
}

interface PushSubscriptionChangeEventLike extends Event {
  oldSubscription: PushSubscription | null;
  newSubscription: PushSubscription | null;
  waitUntil(promise: Promise<unknown>): void;
}

interface MinimalServiceWorker {
  location: Location;
  registration: ServiceWorkerRegistration;
  clients: Clients;
  addEventListener(type: string, listener: (event: Event) => void): void;
}

const sw = self as unknown as MinimalServiceWorker;
const ICON = '/icons/icon-192.png';
const BADGE = '/icons/badge-72.png';

function readPayload(event: PushEventLike): PushPayload | null {
  let value: unknown;
  try {
    value = event.data?.json();
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const payload = value as Record<string, unknown>;
  if (payload.v !== 1 || typeof payload.id !== 'string' || typeof payload.title !== 'string') {
    return null;
  }
  return {
    v: 1,
    id: payload.id,
    title: payload.title,
    body: typeof payload.body === 'string' ? payload.body : '',
    url: typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/',
    tag: typeof payload.tag === 'string' && payload.tag.length > 0 ? payload.tag : payload.id,
    type: typeof payload.type === 'string' ? payload.type : '',
  };
}

/** A focused, visible window receives `notification.created` instead. */
async function hasFocusedWindow(): Promise<boolean> {
  const windows = (await sw.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  })) as WindowClient[];
  return windows.some((client) => client.focused && client.visibilityState === 'visible');
}

async function showPush(event: PushEventLike): Promise<void> {
  const payload = readPayload(event);
  if (!payload) {
    return;
  }
  if (await hasFocusedWindow()) {
    return;
  }
  await sw.registration.showNotification(payload.title, {
    body: payload.body,
    tag: payload.tag,
    icon: ICON,
    badge: BADGE,
    data: { id: payload.id, url: payload.url, type: payload.type },
  });
}

sw.addEventListener('push', (event) => {
  (event as PushEventLike).waitUntil(showPush(event as PushEventLike));
});

sw.addEventListener('notificationclick', (event) => {
  const click = event as NotificationClickEventLike;
  click.waitUntil(
    (async () => {
      click.notification.close();
      const data = click.notification.data as { url?: unknown } | undefined;
      const path = typeof data?.url === 'string' && data.url.startsWith('/') ? data.url : '/';
      const target = new URL(path, sw.location.origin).href;
      const windows = (await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })) as WindowClient[];

      const existing = windows.find((client) => client.url.startsWith(sw.location.origin));
      if (existing) {
        await existing.focus();
        if (existing.url !== target) {
          await existing.navigate(target);
        }
        return;
      }
      await sw.clients.openWindow(target);
    })(),
  );
});

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - (normalized.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function encodeBase64Url(buffer: ArrayBuffer | null): string | null {
  if (!buffer) {
    return null;
  }
  let binary = '';
  for (const byte of new Uint8Array(buffer)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Re-registers after the browser rotates the subscription (iOS does this). */
async function resubscribe(event: PushSubscriptionChangeEventLike): Promise<void> {
  try {
    let subscription = event.newSubscription;
    if (!subscription) {
      const keyResponse = await fetch('/api/v1/push/vapid-public-key', {
        credentials: 'same-origin',
      });
      if (!keyResponse.ok) {
        return;
      }
      const { publicKey } = (await keyResponse.json()) as { publicKey?: unknown };
      if (typeof publicKey !== 'string') {
        return;
      }
      subscription = await sw.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeBase64Url(publicKey),
      });
    }

    const p256dh = encodeBase64Url(subscription.getKey('p256dh'));
    const auth = encodeBase64Url(subscription.getKey('auth'));
    if (!p256dh || !auth) {
      return;
    }
    await fetch('/api/v1/push/subscriptions', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/json',
        'x-requested-with': 'collab',
      },
      body: JSON.stringify({
        endpoint: subscription.endpoint,
        keys: { p256dh, auth },
        userAgent: navigator.userAgent,
      }),
    });
  } catch {
    // Best effort; the next app visit can re-subscribe from the client helper.
  }
}

sw.addEventListener('pushsubscriptionchange', (event) => {
  const change = event as PushSubscriptionChangeEventLike;
  change.waitUntil(resubscribe(change));
});
