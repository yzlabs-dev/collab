import { AppErrorShape } from '@collab/shared';

export type ApiErrorShape = typeof AppErrorShape._output;

/** Normalises any API response body into the shared error envelope. */
export async function normalizeApiError(response: Response): Promise<ApiErrorShape> {
  const body: unknown = await response.json().catch(() => null);
  const parsed = AppErrorShape.safeParse(body);
  if (parsed.success) {
    return parsed.data;
  }

  return {
    error: {
      code: 'internal',
      message: response.statusText || 'Request failed',
      details: { status: response.status },
    },
  };
}
