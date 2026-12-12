import { z } from 'zod';

/** Specific reasons carried in `error.details.reason` for a `409 conflict`. */
export const CONFLICT_REASONS = [
  'email_in_use',
  'invite_open',
  'last_admin',
  'project_archived',
  'name_taken',
  'already_member',
  'poll_closed',
  'folder_not_empty',
] as const;
export type ConflictReason = (typeof CONFLICT_REASONS)[number];
export const ConflictReason = z.enum(CONFLICT_REASONS);

/**
 * Every error code in `docs/API_SPEC.md` §1, including invite errors and the
 * conflict reasons carried in `details.reason`.
 */
export const ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'version_conflict',
  'payload_too_large',
  'unsupported_media_type',
  'validation_failed',
  'rate_limited',
  'internal',
  'invite_invalid',
  'invite_email_mismatch',
  ...CONFLICT_REASONS,
] as const;

export const ErrorCode = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** HTTP status for each error code. */
const STATUS_BY_CODE: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  version_conflict: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  validation_failed: 422,
  rate_limited: 429,
  internal: 500,
  invite_invalid: 400,
  invite_email_mismatch: 400,
  email_in_use: 409,
  invite_open: 409,
  last_admin: 409,
  project_archived: 409,
  name_taken: 409,
  already_member: 409,
  poll_closed: 409,
  folder_not_empty: 409,
};

const DEFAULT_MESSAGES: Record<ErrorCode, string> = {
  bad_request: 'Bad request',
  unauthorized: 'Not signed in',
  forbidden: 'Not allowed',
  not_found: 'Not found',
  conflict: 'Conflict',
  version_conflict: 'The resource changed since you loaded it',
  payload_too_large: 'Upload is too large',
  unsupported_media_type: 'File type is not allowed',
  validation_failed: 'Validation failed',
  rate_limited: 'Too many requests',
  internal: 'Internal server error',
  invite_invalid: 'Invite is invalid or expired',
  invite_email_mismatch: 'Invite was issued to a different email address',
  email_in_use: 'Email is already in use',
  invite_open: 'An invite for this email is already open',
  last_admin: 'At least one active admin is required',
  project_archived: 'Project is archived',
  name_taken: 'Name is already taken',
  already_member: 'Already a member',
  poll_closed: 'Poll is closed',
  folder_not_empty: 'Folder is not empty',
};

/** HTTP status for an error code. */
export function statusForErrorCode(code: ErrorCode): number {
  return STATUS_BY_CODE[code];
}

/** Serialized API error envelope: `{ error: { code, message, details? } }`. */
export const AppErrorShape = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type AppErrorShape = z.infer<typeof AppErrorShape>;

/** Typed application error. Throw in services; a single handler serializes it. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message?: string, details?: unknown) {
    super(message ?? DEFAULT_MESSAGES[code]);
    this.name = 'AppError';
    this.code = code;
    this.status = statusForErrorCode(code);
    if (details !== undefined) {
      this.details = details;
    }
  }

  /** The API error envelope for this error. */
  toShape(): AppErrorShape {
    const error: AppErrorShape['error'] = { code: this.code, message: this.message };
    if (this.details !== undefined) {
      error.details = this.details;
    }
    return { error };
  }

  toJSON(): AppErrorShape {
    return this.toShape();
  }
}

/** Type guard for an `AppError` instance. */
export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}
