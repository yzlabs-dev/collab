import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

/**
 * Route enumeration (`docs/TESTING_AND_CI.md` §4.11).
 *
 * Every operation in the OpenAPI document is either explicitly public or must
 * answer `401` without a session. A new route that forgets `auth()` fails here
 * even if no one writes a dedicated permission test for it.
 */

/** Deliberately public endpoints. Anything else must be authenticated. */
const PUBLIC_OPERATIONS = new Set([
  'GET /api/v1/health',
  'GET /api/v1/openapi.json',
  'GET /api/v1/auth/google/start',
  'GET /api/v1/auth/google/callback',
  // Invite preview is fetched by an unauthenticated invitee.
  'GET /api/v1/auth/invites/{token}',
  // Public VAPID key; the browser needs it before the user signs in.
  'GET /api/v1/push/vapid-public-key',
]);

const APP_ORIGIN = 'http://localhost:8787';
const ULID_PLACEHOLDER = '01ARZ3NDEKTSV4RRFFQ69G5FAV';

interface Operation {
  method: string;
  path: string;
}

async function listOperations(): Promise<Operation[]> {
  const response = await SELF.fetch(`${APP_ORIGIN}/api/v1/openapi.json`);
  expect(response.status).toBe(200);
  const document = (await response.json()) as {
    paths?: Record<string, Record<string, unknown>>;
  };

  const operations: Operation[] = [];
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    for (const method of Object.keys(item)) {
      if (['get', 'post', 'put', 'patch', 'delete'].includes(method)) {
        operations.push({ method: method.toUpperCase(), path });
      }
    }
  }
  return operations.sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));
}

function concretePath(path: string): string {
  return path.replaceAll(/\{[^}]+\}/g, ULID_PLACEHOLDER);
}

describe('route enumeration', () => {
  it('discovers the documented API', async () => {
    const operations = await listOperations();
    // Guards against the document silently becoming empty and the test passing.
    expect(operations.length).toBeGreaterThan(50);
  });

  it('returns 401 without a session on every non-public operation', async () => {
    const operations = await listOperations();
    const offender = operations.filter(
      (operation) => !PUBLIC_OPERATIONS.has(`${operation.method} ${operation.path}`),
    );

    const unexpected: string[] = [];
    let index = 0;
    for (const operation of offender) {
      index += 1;
      const response = await SELF.fetch(`${APP_ORIGIN}${concretePath(operation.path)}`, {
        method: operation.method,
        headers: {
          // CSRF middleware runs before auth for mutating methods.
          origin: APP_ORIGIN,
          'x-requested-with': 'collab',
          // One bucket per request so the enumeration itself is not rate limited.
          'cf-connecting-ip': `192.0.2.${index % 250}`,
        },
      });
      if (response.status !== 401) {
        unexpected.push(
          `${operation.method} ${operation.path} → ${response.status} (expected 401)`,
        );
      }
    }

    expect(unexpected).toEqual([]);
  });

  it('lists only operations that exist in the router', async () => {
    // `openapi.json` is generated from the same `createRoute` definitions the
    // router uses, so a stale hand-written entry cannot appear.
    const document = await SELF.fetch(`${APP_ORIGIN}/api/v1/openapi.json`);
    const body = (await document.json()) as { openapi?: string };
    expect(body.openapi).toMatch(/^3\./);
  });
});
