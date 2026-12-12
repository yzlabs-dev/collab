import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';

export const OAUTH_STATE_COOKIE = '__Host-oauth';

export function readOAuthStateCookie(c: Context): string | undefined {
  return getCookie(c, OAUTH_STATE_COOKIE);
}

export function setOAuthStateCookie(c: Context, value: string): void {
  setCookie(c, OAUTH_STATE_COOKIE, value, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 600,
  });
}

export function clearOAuthStateCookie(c: Context): void {
  deleteCookie(c, OAUTH_STATE_COOKIE, {
    secure: true,
    sameSite: 'Lax',
    path: '/',
  });
}
