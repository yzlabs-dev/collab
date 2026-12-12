import { AppErrorShape } from '@collab/shared';
import { normalizeApiError } from './errors';
import { apiFetch } from './request';

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function failed(response: Response): Promise<ApiRequestError> {
  const body = await normalizeApiError(response);
  return new ApiRequestError(
    response.status,
    body.error.code,
    body.error.message,
    body.error.details,
  );
}

/** JSON request with the CSRF header; throws ApiRequestError for non-2xx. */
export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const response = await apiFetch(path, { ...init, headers });
  if (!response.ok) throw await failed(response);
  return (await response.json()) as T;
}

/** Request without a response body (204), still throwing on errors. */
export async function apiVoid(path: string, init: RequestInit = {}): Promise<void> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const response = await apiFetch(path, { ...init, headers });
  if (!response.ok) throw await failed(response);
}

/** Parses a shared error envelope from a response, for callers that hold one. */
export async function errorFrom(response: Response): Promise<ApiRequestError> {
  return failed(response);
}

export type { AppErrorShape };
