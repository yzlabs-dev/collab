import { MAX_UPLOAD_BYTES, AppError, AppErrorShape } from '@collab/shared';
import { SELF, env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import { app } from '../src/app';
import type { Env } from '../src/env';
import { serializeError } from '../src/middleware/error-handler';
import { z } from 'zod';

const bindings = env as unknown as Env;
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('GET /api/v1/health', () => {
  it('reports health with a request id', async () => {
    const response = await SELF.fetch('http://localhost/api/v1/health');
    const body = (await response.json()) as { ok: boolean; time: number };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(Number.isInteger(body.time)).toBe(true);
    expect(response.headers.get('x-request-id')).toMatch(REQUEST_ID);
  });

  it('returns a different request id per request', async () => {
    const first = await SELF.fetch('http://localhost/api/v1/health');
    const second = await SELF.fetch('http://localhost/api/v1/health');
    expect(first.headers.get('x-request-id')).not.toBe(second.headers.get('x-request-id'));
  });

  it('serves the OpenAPI document with API-prefixed paths', async () => {
    const response = await SELF.fetch('http://localhost/api/v1/openapi.json');
    const document = (await response.json()) as { paths: Record<string, unknown> };

    expect(response.status).toBe(200);
    expect(document.paths['/api/v1/health']).toBeDefined();
  });
});

describe('unknown API routes', () => {
  it.each(['/api/v1/does-not-exist', '/api/unknown'])('returns a JSON 404 for %s', async (path) => {
    const response = await SELF.fetch(`http://localhost${path}`);
    const body = AppErrorShape.parse(await response.json());

    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(body.error.code).toBe('not_found');
    expect(response.headers.get('x-request-id')).toMatch(REQUEST_ID);
  });
});

describe('error mapping', () => {
  it('serializes AppError to the standard envelope', () => {
    const { status, body } = serializeError(new AppError('forbidden'), 'req-1');
    expect(status).toBe(403);
    expect(body).toEqual({ error: { code: 'forbidden', message: 'Not allowed' } });
  });

  it('maps validation errors to 422 with issues', () => {
    const zodError = z.object({ name: z.string() }).safeParse({}).error!;
    const { status, body } = serializeError(zodError, 'req-1');
    expect(status).toBe(422);
    expect(body.error.code).toBe('validation_failed');
    expect(body.error.details).toBeDefined();
  });

  it('hides unknown error messages and exposes the request id', () => {
    const { status, body } = serializeError(new Error('secret detail'), 'req-42');
    expect(status).toBe(500);
    expect(body).toEqual({
      error: {
        code: 'internal',
        message: 'Internal server error',
        details: { requestId: 'req-42' },
      },
    });
  });

  it('returns a 500 without leaking details when configuration is invalid', async () => {
    const response = await app.request('http://localhost/api/v1/health', undefined, {
      ...bindings,
      APP_ORIGIN: 'not-a-url',
    } as Env);
    const body = (await response.json()) as {
      error: { code: string; message: string; details: { requestId: string } };
    };

    expect(response.status).toBe(500);
    expect(body.error.code).toBe('internal');
    expect(body.error.message).toBe('Internal server error');
    expect(body.error.details.requestId).toBe(response.headers.get('x-request-id'));
    expect(JSON.stringify(body)).not.toContain('not-a-url');
  });

  it('rejects declared bodies larger than the upload limit', async () => {
    const response = await app.request(
      'http://localhost/api/v1/health',
      { headers: { 'content-length': String(MAX_UPLOAD_BYTES + 1) } },
      bindings,
    );
    expect(response.status).toBe(413);
    expect(AppErrorShape.parse(await response.json()).error.code).toBe('payload_too_large');
  });
});

describe('structured logging', () => {
  it('logs JSON with the request id and no request headers', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const response = await app.request(
        'http://localhost/api/v1/health',
        { headers: { cookie: 'session=secret', authorization: 'Bearer secret' } },
        bindings,
      );
      const lines = spy.mock.calls.map((call) => String(call[0]));
      const entry = lines
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .find((candidate) => candidate.status === 200);

      expect(entry).toBeDefined();
      expect(entry?.requestId).toBe(response.headers.get('x-request-id'));
      expect(entry?.method).toBe('GET');
      expect(entry?.path).toBe('/api/v1/health');
      expect(JSON.stringify(entry)).not.toContain('secret');
    } finally {
      spy.mockRestore();
    }
  });
});
