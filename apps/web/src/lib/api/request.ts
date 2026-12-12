/**
 * Fetch for mutating API calls. Adds the CSRF header required by
 * `docs/AUTH_AND_PERMISSIONS.md` §5 and sends same-origin cookies.
 */
export function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'collab');
  return fetch(input, { ...init, headers, credentials: 'same-origin' });
}
