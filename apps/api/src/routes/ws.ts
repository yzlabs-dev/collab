import { AppError, WS_CLOSE_CODES } from '@collab/shared';
import type { RouteRegistrar } from './types';
import { auth } from '../middleware/auth';
import {
  TRUSTED_DEVICE_LABEL_HEADER,
  TRUSTED_SESSION_ID_HEADER,
  TRUSTED_USER_ID_HEADER,
  TRUSTED_USER_ROLE_HEADER,
} from '../do/headers';
import { deviceLabel } from './me-sessions';

/**
 * `GET /api/v1/ws` (`docs/REALTIME_CHAT.md` §4). Validates the session through
 * the normal auth middleware, enforces a same-origin upgrade, then hands the
 * request to the user's `UserDO` with trusted identity headers.
 */
export const registerWebSocketRoutes: RouteRegistrar = (app) => {
  app.get('/ws', auth(), async (c) => {
    const request = c.req.raw;
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      throw new AppError('bad_request', 'WebSocket upgrade required');
    }

    const originHeader = request.headers.get('origin');
    let origin: string | null;
    try {
      origin = originHeader ? new URL(originHeader).origin : null;
    } catch {
      origin = null;
    }
    const appOrigin = new URL(c.env.APP_ORIGIN).origin;

    if (origin !== appOrigin) {
      c.header('x-ws-close-code', String(WS_CLOSE_CODES.originRejected));
      return c.json(
        new AppError('forbidden', 'Origin not allowed', {
          closeCode: WS_CLOSE_CODES.originRejected,
        }).toShape(),
        403,
      );
    }

    const headers = new Headers(request.headers);
    for (const name of [
      TRUSTED_USER_ID_HEADER,
      TRUSTED_SESSION_ID_HEADER,
      TRUSTED_USER_ROLE_HEADER,
      TRUSTED_DEVICE_LABEL_HEADER,
    ]) {
      headers.delete(name);
    }
    headers.set(TRUSTED_USER_ID_HEADER, c.var.user.id);
    headers.set(TRUSTED_SESSION_ID_HEADER, c.var.session.id);
    headers.set(TRUSTED_USER_ROLE_HEADER, c.var.user.role);
    headers.set(TRUSTED_DEVICE_LABEL_HEADER, deviceLabel(c.var.session.userAgent));

    const stub = c.env.USER_DO.get(c.env.USER_DO.idFromName(c.var.user.id));
    return stub.fetch(new Request(request.url, { method: 'GET', headers }));
  });
};
