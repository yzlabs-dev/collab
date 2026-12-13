/**
 * Pure routing rules shared by `src/service-worker.ts` and its unit tests.
 * The service worker must never cache API responses or file downloads.
 */

export const SHELL_CACHE_PREFIX = 'collab-shell-';

/** Message the page posts to a waiting worker only after the user chooses Reload. */
export const SKIP_WAITING_MESSAGE = 'SKIP_WAITING';

export type RequestClass = 'navigation' | 'precache' | 'passthrough';

export interface RequestDescriptor {
  url: string;
  method?: string;
  mode?: string;
}

export function shellCacheName(version: string): string {
  return `${SHELL_CACHE_PREFIX}${version}`;
}

/** Cache names from a previous app version; only these are deleted on activate. */
export function staleShellCaches(existing: readonly string[], current: string): string[] {
  return existing.filter((name) => name.startsWith(SHELL_CACHE_PREFIX) && name !== current);
}

/**
 * A waiting worker activates as soon as the page is hidden. Activation alone
 * never reloads the page, so open editors keep their state; it only means the
 * new worker (and therefore its `push` handler) serves from then on. Without
 * this, a device keeps running an old worker until someone accepts the toast.
 */
export interface AutoActivateInput {
  visibility: 'hidden' | 'visible';
  hasWaiting: boolean;
  reloading: boolean;
}

export function shouldActivateWhenHidden(input: AutoActivateInput): boolean {
  return input.visibility === 'hidden' && input.hasWaiting && !input.reloading;
}

/** API, downloads and previews bypass the service worker cache entirely. */
export function isNeverCachedPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (lower === '/api' || lower.startsWith('/api/')) return true;
  return /\/(download|preview)(\/|$)/.test(lower);
}

/**
 * - `navigation`: network first, cached `index.html` fallback when offline.
 * - `precache`: build/static asset served cache-first from the versioned shell.
 * - `passthrough`: every other request, including all API traffic.
 */
export function classifyRequest(
  request: RequestDescriptor,
  precached: ReadonlySet<string>,
  origin: string,
): RequestClass {
  if ((request.method ?? 'GET').toUpperCase() !== 'GET') return 'passthrough';

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return 'passthrough';
  }
  if (url.origin !== origin) return 'passthrough';
  if (isNeverCachedPath(url.pathname)) return 'passthrough';
  if ((request.mode ?? '') === 'navigate') return 'navigation';
  return precached.has(url.pathname) ? 'precache' : 'passthrough';
}

export function isSkipWaitingMessage(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { type?: unknown }).type === SKIP_WAITING_MESSAGE
  );
}
