import { describe, expect, it } from 'vitest';
import {
  classifyRequest,
  isNeverCachedPath,
  isSkipWaitingMessage,
  shouldActivateWhenHidden,
  shellCacheName,
  staleShellCaches,
  SKIP_WAITING_MESSAGE,
  SHELL_CACHE_PREFIX,
} from '$lib/features/pwa/sw-routing';

const ORIGIN = 'https://collab.example';
const PRECACHED = new Set(['/index.html', '/_app/immutable/entry.js', '/icons/icon-192.png']);

function classify(url: string, overrides: { method?: string; mode?: string } = {}) {
  return classifyRequest({ url, ...overrides }, PRECACHED, ORIGIN);
}

describe('service worker routing', () => {
  it('versions the shell cache and only cleans older shell caches', () => {
    const current = shellCacheName('abc123');
    expect(current).toBe(`${SHELL_CACHE_PREFIX}abc123`);
    expect(
      staleShellCaches(
        [current, `${SHELL_CACHE_PREFIX}old`, 'push-notifications', 'runtime'],
        current,
      ),
    ).toEqual([`${SHELL_CACHE_PREFIX}old`]);
  });

  it('never caches API, download or preview paths', () => {
    expect(isNeverCachedPath('/api/v1/me')).toBe(true);
    expect(isNeverCachedPath('/api')).toBe(true);
    expect(isNeverCachedPath('/files/abc/download')).toBe(true);
    expect(isNeverCachedPath('/documents/abc/preview')).toBe(true);
    expect(isNeverCachedPath('/icons/icon-192.png')).toBe(false);
    expect(isNeverCachedPath('/chat')).toBe(false);
  });

  it('routes navigation requests to the network-first shell handler', () => {
    expect(classify(`${ORIGIN}/chat/123`, { mode: 'navigate' })).toBe('navigation');
    expect(classify(`${ORIGIN}/`, { mode: 'navigate' })).toBe('navigation');
    // An address-bar navigation to the API must still pass straight through.
    expect(classify(`${ORIGIN}/api/v1/me`, { mode: 'navigate' })).toBe('passthrough');
  });

  it('serves only precached assets from the cache', () => {
    expect(classify(`${ORIGIN}/_app/immutable/entry.js`)).toBe('precache');
    expect(classify(`${ORIGIN}/icons/icon-192.png`)).toBe('precache');
    expect(classify(`${ORIGIN}/api/v1/files/abc/download`)).toBe('passthrough');
    expect(classify(`${ORIGIN}/api/v1/documents/abc/preview`)).toBe('passthrough');
    expect(classify(`${ORIGIN}/unknown.txt`)).toBe('passthrough');
  });

  it('passes non-GET, cross-origin and malformed requests through', () => {
    expect(classify(`${ORIGIN}/api/v1/tasks`, { method: 'POST' })).toBe('passthrough');
    expect(classify(`${ORIGIN}/_app/immutable/entry.js`, { method: 'HEAD' })).toBe('passthrough');
    expect(classify('https://cdn.example/_app/immutable/entry.js')).toBe('passthrough');
    expect(classify('not a url')).toBe('passthrough');
  });

  it('activates a waiting worker only while hidden and not already reloading', () => {
    expect(
      shouldActivateWhenHidden({ visibility: 'hidden', hasWaiting: true, reloading: false }),
    ).toBe(true);
    expect(
      shouldActivateWhenHidden({ visibility: 'visible', hasWaiting: true, reloading: false }),
    ).toBe(false);
    expect(
      shouldActivateWhenHidden({ visibility: 'hidden', hasWaiting: false, reloading: false }),
    ).toBe(false);
    expect(
      shouldActivateWhenHidden({ visibility: 'hidden', hasWaiting: true, reloading: true }),
    ).toBe(false);
  });

  it('accepts only the explicit skip-waiting message', () => {
    expect(isSkipWaitingMessage({ type: SKIP_WAITING_MESSAGE })).toBe(true);
    expect(isSkipWaitingMessage({ type: 'SKIP_WAITING', extra: true })).toBe(true);
    expect(isSkipWaitingMessage({ type: 'skip_waiting' })).toBe(false);
    expect(isSkipWaitingMessage('SKIP_WAITING')).toBe(false);
    expect(isSkipWaitingMessage(null)).toBe(false);
  });
});
