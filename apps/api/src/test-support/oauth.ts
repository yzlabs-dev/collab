import { getCookie } from 'hono/cookie';
import { Hono } from 'hono';
import type { AppEnv, Env } from '../env';
import { base64UrlDecodeBytes, base64UrlEncodeBytes, randomToken } from '../lib/crypto';

/**
 * Local Google OAuth double, mounted at `/api/v1/__test/oauth` in development
 * and test builds only, so the whole sign-in flow (PKCE start, authorize,
 * callback, JWKS verification) runs in E2E without Google.
 *
 * State lives in KV, not module memory: `wrangler dev` may serve the redirect
 * and the token exchange from different isolates.
 */
export const OAUTH_IDENTITY_COOKIE = '__test_oauth';
const KEY_RECORD = '__test:oauth:key';
const CODE_PREFIX = '__test:oauth:code:';
const CODE_TTL_SECONDS = 300;
const KID = 'dev-key';

interface StoredKey {
  kid: string;
  privateJwk: JsonWebKey;
  publicJwk: JsonWebKey;
}

interface StoredCode {
  sub: string;
  email: string;
  name: string;
  nonce: string;
  clientId: string;
  expiresAt: number;
}

export interface StubIdentity {
  sub: string;
  email: string;
  name: string;
}

const encoder = new TextEncoder();

/** E2E sets this cookie to choose the Google account the stub returns. */
export function encodeIdentityCookie(identity: StubIdentity): string {
  return base64UrlEncodeBytes(encoder.encode(JSON.stringify(identity)));
}

async function loadKey(env: Env): Promise<StoredKey> {
  const stored = await env.KV.get(KEY_RECORD, 'json');
  if (stored) {
    return stored as StoredKey;
  }

  const pair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;

  const value: StoredKey = {
    kid: KID,
    privateJwk: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey,
    publicJwk: (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey,
  };
  await env.KV.put(KEY_RECORD, JSON.stringify(value));
  return value;
}

async function signIdToken(
  key: StoredKey,
  claims: StoredCode,
  nowSeconds: number,
): Promise<string> {
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    key.privateJwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const header = { alg: 'RS256', kid: key.kid, typ: 'JWT' };
  const payload = {
    iss: 'https://accounts.google.com',
    aud: claims.clientId,
    sub: claims.sub,
    email: claims.email,
    email_verified: true,
    name: claims.name,
    nonce: claims.nonce,
    iat: nowSeconds,
    exp: nowSeconds + 300,
  };
  const signingInput = `${base64UrlEncodeBytes(encoder.encode(JSON.stringify(header)))}.${base64UrlEncodeBytes(encoder.encode(JSON.stringify(payload)))}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    signingKey,
    encoder.encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(signature))}`;
}

function readIdentity(cookieValue: string | undefined): StubIdentity | undefined {
  if (cookieValue) {
    try {
      const parsed = JSON.parse(
        new TextDecoder().decode(base64UrlDecodeBytes(decodeURIComponent(cookieValue))),
      ) as Partial<StubIdentity>;
      if (typeof parsed.email === 'string' && parsed.email.length > 0) {
        return {
          sub: typeof parsed.sub === 'string' ? parsed.sub : `stub-${parsed.email}`,
          email: parsed.email,
          name: typeof parsed.name === 'string' ? parsed.name : parsed.email.split('@')[0]!,
        };
      }
    } catch {
      // Fall through to the default identity.
    }
  }
  return undefined;
}

/**
 * Without an E2E identity cookie the stub signs in as the locally bootstrapped
 * admin, so a browser and `pnpm local` agree on the account that already
 * exists. A hard-coded address would answer `no_access` on every first sign-in.
 */
function defaultIdentity(env: Env): StubIdentity {
  const email = env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  if (!email) {
    return { sub: 'stub-default', email: 'dev-user@example.com', name: 'Dev User' };
  }
  return { sub: `stub-${email}`, email, name: email.split('@')[0]! };
}

/** The stub's routes. Mount with `app.route('/__test/oauth', oauthStubApp())`. */
export function oauthStubApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/jwks', async (c) => {
    const key = await loadKey(c.env);
    return c.json({ keys: [{ ...key.publicJwk, kid: key.kid, alg: 'RS256', use: 'sig' }] });
  });

  app.get('/.well-known/jwks.json', async (c) => {
    const key = await loadKey(c.env);
    return c.json({ keys: [{ ...key.publicJwk, kid: key.kid, alg: 'RS256', use: 'sig' }] });
  });

  app.get('/authorize', async (c) => {
    const query = new URL(c.req.url).searchParams;
    const redirectUri = query.get('redirect_uri');
    const state = query.get('state') ?? '';
    const nonce = query.get('nonce') ?? '';
    const clientId = query.get('client_id') ?? 'dev-client';
    if (!redirectUri) {
      return c.json({ error: 'invalid_request' }, 400);
    }

    const identity = readIdentity(getCookie(c, OAUTH_IDENTITY_COOKIE)) ?? defaultIdentity(c.env);
    const code = randomToken(24);
    const record: StoredCode = {
      sub: identity.sub,
      email: identity.email,
      name: identity.name,
      nonce,
      clientId,
      expiresAt: Date.now() + CODE_TTL_SECONDS * 1000,
    };
    await c.env.KV.put(`${CODE_PREFIX}${code}`, JSON.stringify(record), {
      expirationTtl: CODE_TTL_SECONDS,
    });

    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    target.searchParams.set('state', state);
    return c.redirect(target.toString(), 302);
  });

  app.post('/token', async (c) => {
    const form = await c.req.formData();
    const code = form.get('code');
    if (typeof code !== 'string' || code.length === 0) {
      return c.json({ error: 'invalid_grant' }, 400);
    }
    const stored = await c.env.KV.get(`${CODE_PREFIX}${code}`, 'json');
    if (!stored) {
      return c.json({ error: 'invalid_grant' }, 400);
    }
    await c.env.KV.delete(`${CODE_PREFIX}${code}`);
    const record = stored as StoredCode;
    const key = await loadKey(c.env);
    const idToken = await signIdToken(key, record, Math.floor(Date.now() / 1000));
    return c.json({
      id_token: idToken,
      access_token: 'stub-access-token',
      token_type: 'Bearer',
      expires_in: 3600,
    });
  });

  return app;
}
