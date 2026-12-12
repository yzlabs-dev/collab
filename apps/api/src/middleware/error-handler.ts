import { AppError, AppErrorShape, isAppError } from '@collab/shared';
import type { ErrorHandler, NotFoundHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import type { AppEnv } from '../env';

export interface SerializedError {
  status: number;
  body: AppErrorShape;
}

/**
 * Maps any thrown value to the standard error envelope. Unknown errors never
 * leak their message; only the request id is exposed for support.
 */
export function serializeError(error: unknown, requestId: string): SerializedError {
  if (isAppError(error)) {
    return { status: error.status, body: error.toShape() };
  }

  if (error instanceof z.ZodError) {
    return {
      status: 422,
      body: {
        error: {
          code: 'validation_failed',
          message: 'Validation failed',
          details: { issues: error.issues },
        },
      },
    };
  }

  return {
    status: 500,
    body: {
      error: {
        code: 'internal',
        message: 'Internal server error',
        details: { requestId },
      },
    },
  };
}

export const errorHandler: ErrorHandler<AppEnv> = (error, c) => {
  const requestId = c.get('requestId') ?? 'unknown';
  const { status, body } = serializeError(error, requestId);

  if (status >= 500) {
    console.error(
      JSON.stringify({
        level: 'error',
        requestId,
        name: error instanceof Error ? error.name : 'UnknownError',
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      }),
    );
  }

  return c.json(body, status as ContentfulStatusCode);
};

export const notFoundHandler: NotFoundHandler<AppEnv> = (c) => {
  return c.json(new AppError('not_found').toShape(), 404);
};
