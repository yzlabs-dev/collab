import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

/**
 * Baseline headers from `docs/AUTH_AND_PERMISSIONS.md` §10. CSP keeps
 * `'unsafe-inline'` for the SvelteKit inline bootstrap and theme script; T018
 * tightens it with hashes/nonces.
 */
export function securityHeaderEntries(origin: string): Record<string, string> {
  const url = new URL(origin);
  const socketOrigin = `${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}`;

  return {
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://lh3.googleusercontent.com",
      `connect-src 'self' ${socketOrigin}`,
      "font-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
}

/** Adds the baseline headers to a response produced outside Hono (assets). */
export function applySecurityHeaders(response: Response, origin: string): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaderEntries(origin))) {
    if (!headers.has(name)) {
      headers.set(name, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Sets the baseline headers before routing so error and 404 responses get them too. */
export const securityHeaders = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  for (const [name, value] of Object.entries(securityHeaderEntries(c.env.APP_ORIGIN))) {
    c.header(name, value);
  }
  await next();
};
