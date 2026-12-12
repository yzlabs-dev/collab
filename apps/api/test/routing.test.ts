import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import type { Env } from '../src/env';

const bindings = env as unknown as Env;
const context = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
} as unknown as ExecutionContext;
const spaFixture = '<!doctype html><html><body><div id="svelte">SPA fixture</div></body></html>';

function expectBaselineHeaders(response: Response): void {
  expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
  expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  expect(response.headers.get('strict-transport-security')).toBe(
    'max-age=63072000; includeSubDomains',
  );
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  expect(response.headers.get('permissions-policy')).toBe(
    'camera=(), microphone=(), geolocation=()',
  );
}

describe('single-origin routing', () => {
  it('serves the health endpoint from the Worker', async () => {
    const response = await SELF.fetch('http://localhost/api/v1/health');
    expect(response.status).toBe(200);
    expectBaselineHeaders(response);
  });

  it('returns a JSON 404 for unknown API paths instead of the SPA', async () => {
    const response = await SELF.fetch('http://localhost/api/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toMatchObject({ error: { code: 'not_found' } });
    expectBaselineHeaders(response);
  });

  it('serves the SPA fixture for non-API paths through the assets layer', async () => {
    const response = await SELF.fetch('http://localhost/projects/abc');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(await response.text()).toContain('SPA fixture');
  });

  it('falls back to the SPA for deep links through the assets binding', async () => {
    const assets = {
      fetch: async () => new Response(spaFixture, { headers: { 'content-type': 'text/html' } }),
    } as unknown as Fetcher;

    const response = await worker.fetch!(
      new Request('http://localhost/projects/abc'),
      { ...bindings, ASSETS: assets },
      context,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(await response.text()).toContain('SPA fixture');
    expectBaselineHeaders(response);
  });
});
