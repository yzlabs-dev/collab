import { AppError, ErrorCode } from '@collab/shared';
import type { Env } from '../env';
import type { ChannelMutationResult } from './types';

export function channelStub(env: Env, channelId: string) {
  return env.CHANNEL_DO.get(env.CHANNEL_DO.idFromName(channelId));
}

/**
 * Turns a `ChannelDO` result into a value or an `AppError`. Kept in one place
 * so every caller maps error codes identically.
 */
export function unwrapChannelResult<T>(result: ChannelMutationResult<T>): T {
  if (result.ok) return result.data as T;
  const code = ErrorCode.safeParse(result.error.code);
  const details =
    result.error.details !== undefined
      ? result.error.details
      : result.error.retryAfter === undefined
        ? undefined
        : { retryAfter: result.error.retryAfter };
  throw new AppError(code.success ? code.data : 'internal', result.error.message, details);
}
