import { AppError, MAX_UPLOAD_BYTES } from '@collab/shared';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

/** Rejects declared bodies larger than the upload limit before they are read. */
export const bodyLimit = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  const header = c.req.header('content-length');
  if (header !== undefined) {
    const length = Number(header);
    if (!Number.isFinite(length) || length < 0) {
      throw new AppError('bad_request', 'Invalid Content-Length header');
    }
    if (length > MAX_UPLOAD_BYTES) {
      throw new AppError('payload_too_large');
    }
  }
  await next();
};
