import { apiFetch } from '$lib/api/request';

/**
 * Client-side Web Push subscription helper (`NOTIFICATIONS_AND_EVENTS.md` §5.2).
 *
 * Permission is requested only inside {@link subscribeToPush}; call it from a
 * user gesture (an enabled button), never on page load. UI code is responsible
 * for rendering the states this module reports.
 */

export type PushState =
  'unsupported' | 'needs-install' | 'default' | 'denied' | 'granted' | 'subscribed';

const SERVICE_WORKER_URL = '/service-worker.js';
const STORAGE_KEY = 'collab.push.subscription';

interface StoredSubscription {
  endpoint: string;
  id: string;
}

function readStoredSubscription(): StoredSubscription | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredSubscription>;
    return typeof value.endpoint === 'string' && typeof value.id === 'string'
      ? { endpoint: value.endpoint, id: value.id }
      : null;
  } catch {
    return null;
  }
}

function storeSubscription(value: StoredSubscription | null): void {
  try {
    if (value) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Storage can be unavailable (private mode); the API row still works.
  }
}

function isIos(): boolean {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * iOS/iPadOS 16.4+ delivers push only to a home-screen install. Safari in a
 * tab has no `PushManager`, so the UI should show an install hint instead of a
 * permission prompt.
 */
export function isIosNonStandalone(): boolean {
  if (!isIos()) {
    return false;
  }
  const standalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return !standalone;
}

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function getPushState(): Promise<PushState> {
  if (isIosNonStandalone()) {
    return 'needs-install';
  }
  if (!pushSupported()) {
    return 'unsupported';
  }

  const permission = Notification.permission;
  if (permission === 'denied') {
    return 'denied';
  }
  if (permission === 'default') {
    return 'default';
  }

  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  return subscription ? 'subscribed' : 'granted';
}

async function ensureRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) {
    return existing;
  }
  await navigator.serviceWorker.register(SERVICE_WORKER_URL);
  return navigator.serviceWorker.ready;
}

async function fetchApplicationServerKey(): Promise<Uint8Array<ArrayBuffer>> {
  const response = await apiFetch('/api/v1/push/vapid-public-key', {
    credentials: 'same-origin',
  });
  if (!response.ok) {
    throw new Error('Push is not available');
  }
  const body = (await response.json()) as { publicKey?: unknown };
  if (typeof body.publicKey !== 'string') {
    throw new Error('Push is not available');
  }
  const normalized = body.publicKey.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - (normalized.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function encodeKey(buffer: ArrayBuffer | null): string | null {
  if (!buffer) {
    return null;
  }
  let binary = '';
  for (const byte of new Uint8Array(buffer)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Requests notification permission (user gesture required), subscribes the
 * device, and stores the subscription on the server. Reuses an existing
 * browser subscription so the API upsert stays idempotent by endpoint.
 */
export async function subscribeToPush(): Promise<PushState> {
  if (isIosNonStandalone()) {
    return 'needs-install';
  }
  if (!pushSupported()) {
    return 'unsupported';
  }

  const permission =
    Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') {
    return permission === 'denied' ? 'denied' : 'default';
  }

  const registration = await ensureRegistration();
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: await fetchApplicationServerKey(),
    });
  }

  const p256dh = encodeKey(subscription.getKey('p256dh'));
  const auth = encodeKey(subscription.getKey('auth'));
  if (!p256dh || !auth) {
    throw new Error('Browser returned an incomplete push subscription');
  }

  const response = await apiFetch('/api/v1/push/subscriptions', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      endpoint: subscription.endpoint,
      keys: { p256dh, auth },
      userAgent: navigator.userAgent,
    }),
  });
  if (!response.ok) {
    throw new Error('Could not register this device for notifications');
  }
  const body = (await response.json()) as { id?: unknown };
  if (typeof body.id === 'string') {
    storeSubscription({ endpoint: subscription.endpoint, id: body.id });
  }
  return 'subscribed';
}

/** Unsubscribes the browser and removes the server row for this device. */
export async function unsubscribeFromPush(): Promise<PushState> {
  if (!pushSupported()) {
    return 'unsupported';
  }

  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  if (subscription) {
    const stored = readStoredSubscription();
    if (stored && stored.endpoint === subscription.endpoint) {
      await apiFetch(`/api/v1/push/subscriptions/${encodeURIComponent(stored.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
    }
    await subscription.unsubscribe();
  }
  storeSubscription(null);

  return Notification.permission === 'denied' ? 'denied' : 'default';
}
