/// <reference types="@sveltejs/kit" />

import { base, build, files, version } from '$service-worker';
import {
  classifyRequest,
  isSkipWaitingMessage,
  shellCacheName,
  staleShellCaches,
} from '$lib/features/pwa/sw-routing';
import { shouldShowPushBanner } from '$lib/features/pwa/push-visibility';

/**
 * Push handling plus the PWA app-shell cache. The service worker never caches
 * API responses, uploads, downloads or previews (`AGENTS.md`).
 */

interface PushPayload {
  v: 1;
  id: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  type: string;
  force?: boolean;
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
  skipWaiting(): Promise<void>;
  addEventListener(type: string, listener: (event: Event) => void): void;
}

interface FetchEventLike extends Event {
  request: Request;
  respondWith(response: Promise<Response>): void;
  waitUntil(promise: Promise<unknown>): void;
}

interface ExtendableEventLike extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface MessageEventLike extends Event {
  data: unknown;
}

const sw = self as unknown as MinimalServiceWorker;
const ICON = '/icons/icon-192.png';
const BADGE = '/icons/badge-72.png';

const SHELL_CACHE = shellCacheName(version);
const SHELL_FALLBACK = `${base.replace(/\/$/, '')}/index.html`;
const PRECACHE_URLS: readonly string[] = [...new Set([...build, ...files])];
const PRECACHED = new Set(PRECACHE_URLS);

/**
 * Cache a response without its transfer encoding. The Cache API stores the
 * decoded body, so keeping `content-encoding: gzip` would make the browser try
 * to decode it twice and reject the cached shell.
 */
async function cacheAsset(cache: Cache, url: string): Promise<void> {
  try {
    const response = await fetch(url, { cache: 'reload' });
    if (!response.ok) return;
    const headers = new Headers(response.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    await cache.put(
      url,
      new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      }),
    );
  } catch {
    // A single missing asset must not fail the install; the shell still works.
  }
}

/** Cache the build, static files and the SPA entry document (used offline). */
async function precacheShell(): Promise<void> {
  const cache = await caches.open(SHELL_CACHE);
  const urls = [...new Set([...PRECACHE_URLS, SHELL_FALLBACK, `${base}/`])];
  await Promise.all(urls.map((url) => cacheAsset(cache, url)));
}

async function matchShell(): Promise<Response | undefined> {
  const cache = await caches.open(SHELL_CACHE);
  return (await cache.match(SHELL_FALLBACK, { ignoreSearch: true })) ?? cache.match(`${base}/`);
}

async function handleNavigation(event: FetchEventLike): Promise<Response> {
  try {
    return await fetch(event.request);
  } catch {
    try {
      const cached = await matchShell();
      if (cached) return cached;
    } catch {
      // Fall through to a readable response rather than failing the navigation.
    }
    return new Response('You are offline and the app shell is not cached yet.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
}

async function handlePrecache(request: Request): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    return await fetch(request);
  } catch {
    return Response.error();
  }
}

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
    force: payload.force === true,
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
  if (!shouldShowPushBanner(payload, await hasFocusedWindow())) {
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

sw.addEventListener('install', (event) => {
  // Never skipWaiting here. The page activates the waiting worker either when
  // the user chooses Reload in the update toast or, if they ignore it, as soon
  // as the page is hidden — otherwise a device keeps running a stale `push`
  // handler until someone taps Reload.
  (event as ExtendableEventLike).waitUntil(precacheShell());
});

sw.addEventListener('activate', (event) => {
  (event as ExtendableEventLike).waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(staleShellCaches(names, SHELL_CACHE).map((name) => caches.delete(name)));
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('fetch', (event) => {
  const fetchEvent = event as FetchEventLike;
  const route = classifyRequest(fetchEvent.request, PRECACHED, sw.location.origin);
  if (route === 'passthrough') return;
  fetchEvent.respondWith(
    route === 'navigation' ? handleNavigation(fetchEvent) : handlePrecache(fetchEvent.request),
  );
});

sw.addEventListener('message', (event) => {
  if (isSkipWaitingMessage((event as MessageEventLike).data)) {
    void sw.skipWaiting();
  }
});
