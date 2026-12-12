import { expect, test } from '@playwright/test';
import { signInAsUser } from '../utils/user-session';

test.describe.configure({ timeout: 90_000 });

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

interface Manifest {
  name?: string;
  short_name?: string;
  start_url?: string;
  scope?: string;
  display?: string;
  background_color?: string;
  theme_color?: string;
  icons?: ManifestIcon[];
  shortcuts?: { name: string; url: string }[];
}

async function waitForServiceWorkerControl(page: import('@playwright/test').Page): Promise<void> {
  await page.waitForFunction(async () => {
    if (!('serviceWorker' in navigator)) return false;
    const registration = await navigator.serviceWorker.ready;
    return Boolean(registration.active && navigator.serviceWorker.controller);
  });
}

test('E2E-11 manifest is installable and the service worker caches only the shell', async ({
  context,
  page,
}) => {
  const response = await page.request.get('/manifest.webmanifest');
  expect(response.status()).toBe(200);
  const manifest = (await response.json()) as Manifest;

  expect(manifest.name).toBe('collab');
  expect(manifest.short_name).toBe('collab');
  expect(manifest.start_url).toBe('/');
  expect(manifest.scope).toBe('/');
  expect(manifest.display).toBe('standalone');
  expect(manifest.background_color).toBe('#0b0f14');
  expect(manifest.theme_color).toBe('#0b0f14');
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: '192x192', type: 'image/png' }),
      expect.objectContaining({ sizes: '512x512', type: 'image/png' }),
      expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
    ]),
  );
  expect(manifest.shortcuts?.map((shortcut) => shortcut.name)).toEqual(
    expect.arrayContaining(['New task', 'Chat']),
  );

  await signInAsUser(context, {
    email: `e2e-pwa-${Date.now()}@example.com`,
    name: `PWA User ${Date.now()}`,
  });
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  );
  await waitForServiceWorkerControl(page);

  const cachedUrls = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) urls.push(request.url);
    }
    return urls;
  });

  expect(cachedUrls.some((url) => url.endsWith('/index.html'))).toBe(true);
  expect(cachedUrls.some((url) => new URL(url).pathname.startsWith('/api/'))).toBe(false);
  expect(cachedUrls.some((url) => /\/(download|preview)(\/|$)/.test(new URL(url).pathname))).toBe(
    false,
  );
});

test('E2E-11 offline reload shows the app shell and the offline banner', async ({
  context,
  page,
}) => {
  await signInAsUser(context, {
    email: `e2e-pwa-offline-${Date.now()}@example.com`,
    name: `PWA Offline ${Date.now()}`,
  });
  await page.goto('/');
  await waitForServiceWorkerControl(page);

  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByText(/You are offline/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});
