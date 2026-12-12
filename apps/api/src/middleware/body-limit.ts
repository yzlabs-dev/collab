import { AppError, MAX_UPLOAD_BYTES, MAX_UPLOAD_ENVELOPE_BYTES } from '@collab/shared';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

/**
 * Upload routes accept a multipart envelope slightly larger than the 25 MB
 * file cap; the streaming parser enforces the file cap itself. Every other
 * request gets the bare byte limit.
 */
const UPLOAD_PATH = /\/(?:documents|files)$/;

/** Rejects declared bodies larger than the upload limit before they are read. */
export const bodyLimit = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  const header = c.req.header('content-length');
  if (header !== undefined) {
    const length = Number(header);
    if (!Number.isFinite(length) || length < 0) {
      throw new AppError('bad_request', 'Invalid Content-Length header');
    }
    const limit = UPLOAD_PATH.test(c.req.path) ? MAX_UPLOAD_ENVELOPE_BYTES : MAX_UPLOAD_BYTES;
    if (length > limit) {
      throw new AppError('payload_too_large');
    }
  }
  await next();
};
