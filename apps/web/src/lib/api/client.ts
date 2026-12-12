import type { AppType } from '@collab/api';
import { hc } from 'hono/client';

/**
 * Typed Hono RPC client. The Worker and the SPA share one origin in production;
 * in development Vite proxies `/api` to `wrangler dev`.
 */
export function createApiClient(baseUrl = '') {
  return hc<AppType>(baseUrl, {
    headers: { 'X-Requested-With': 'collab' },
  });
}

export const api = createApiClient();
