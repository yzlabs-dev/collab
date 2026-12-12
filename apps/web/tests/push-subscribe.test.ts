import { getPushState, isIosNonStandalone, pushSupported } from '$lib/push/subscribe';
import { afterEach, describe, expect, it, vi } from 'vitest';

const CHROME_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

function setUserAgent(value: string): void {
  Object.defineProperty(navigator, 'userAgent', { value, configurable: true });
}

interface Stubs {
  pushManager?: boolean;
  permission?: NotificationPermission;
  registration?: { pushManager: { getSubscription(): Promise<unknown> } } | null;
}

function install(stubs: Stubs = {}): void {
  const pushManager = stubs.pushManager ?? true;
  if (pushManager) {
    Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true });
  }
  Object.defineProperty(window, 'Notification', {
    value: {
      permission: stubs.permission ?? 'default',
      requestPermission: vi.fn(async () => stubs.permission ?? 'default'),
    },
    configurable: true,
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    value: {
      getRegistration: vi.fn(async () => stubs.registration ?? null),
      register: vi.fn(),
      ready: Promise.resolve(null),
    },
    configurable: true,
  });
}

afterEach(() => {
  Reflect.deleteProperty(window, 'PushManager');
  Reflect.deleteProperty(window, 'Notification');
  Reflect.deleteProperty(navigator, 'serviceWorker');
  setUserAgent(CHROME_UA);
});

describe('Web Push feature detection', () => {
  it('reports unsupported without PushManager and Notification', async () => {
    setUserAgent(CHROME_UA);
    expect(pushSupported()).toBe(false);
    expect(await getPushState()).toBe('unsupported');
  });

  it('reports needs-install for iOS Safari outside the installed PWA', async () => {
    setUserAgent(IPHONE_UA);
    install({ pushManager: false });
    expect(isIosNonStandalone()).toBe(true);
    expect(await getPushState()).toBe('needs-install');
  });

  it('reports permission states without requesting permission', async () => {
    setUserAgent(CHROME_UA);
    install({ permission: 'default' });
    expect(pushSupported()).toBe(true);
    expect(await getPushState()).toBe('default');

    install({ permission: 'denied' });
    expect(await getPushState()).toBe('denied');

    install({ permission: 'granted' });
    expect(await getPushState()).toBe('granted');
  });

  it('reports subscribed when the browser already has a subscription', async () => {
    setUserAgent(CHROME_UA);
    install({
      permission: 'granted',
      registration: { pushManager: { getSubscription: async () => ({ endpoint: 'https://x' }) } },
    });
    expect(await getPushState()).toBe('subscribed');
  });
});
