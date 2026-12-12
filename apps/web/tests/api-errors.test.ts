import { normalizeApiError } from '$lib/api/errors';
import { describe, expect, it } from 'vitest';

describe('normalizeApiError', () => {
  it('returns the shared error envelope from the API', async () => {
    const response = new Response(
      JSON.stringify({ error: { code: 'not_found', message: 'Not found' } }),
      { status: 404, headers: { 'content-type': 'application/json' } },
    );

    await expect(normalizeApiError(response)).resolves.toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
  });

  it('falls back to an internal error for non-conforming bodies', async () => {
    const response = new Response('<html>oops</html>', { status: 502, statusText: 'Bad Gateway' });
    const normalized = await normalizeApiError(response);

    expect(normalized.error.code).toBe('internal');
    expect(normalized.error.message).toBe('Bad Gateway');
  });
});
