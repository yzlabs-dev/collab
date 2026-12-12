import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';
import type { AppConfig } from '../env';
import { SESSION_TTL_MS } from '../services/sessions';

export const SESSION_COOKIE = '__Host-session';
export const DEV_SESSION_COOKIE = 'session';

/**
 * `__Host-` requires Secure, so local development over http uses a plain name
 * (AUTH_AND_PERMISSIONS.md §5). Production and test always use `__Host-session`.
 */
export function sessionCookieName(config: AppConfig): string {
  return config.ENVIRONMENT === 'development' ? DEV_SESSION_COOKIE : SESSION_COOKIE;
}

export function readSessionToken(c: Context, config: AppConfig): string | undefined {
  return getCookie(c, sessionCookieName(config));
}

export function setSessionCookie(c: Context, config: AppConfig, token: string): void {
  setCookie(c, sessionCookieName(config), token, {
    httpOnly: true,
    secure: config.ENVIRONMENT !== 'development',
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(c: Context, config: AppConfig): void {
  deleteCookie(c, sessionCookieName(config), {
    secure: config.ENVIRONMENT !== 'development',
    sameSite: 'Lax',
    path: '/',
  });
}
