import { Hono } from 'hono';
import { base64UrlEncodeBytes } from '../../src/lib/crypto';

const encoder = new TextEncoder();

export interface OAuthStubOptions {
  clientId?: string;
  issuer?: string;
  kid?: string;
}

export interface StubClaims {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  nonce: string;
  aud?: string;
  iss?: string;
  exp?: number;
  iat?: number;
}

/**
 * Minimal Google OAuth stub for tests and E2E: serves a JWKS and exchanges
 * authorization codes for signed RS256 ID tokens with per-code claims.
 */
export class OAuthStub {
  readonly app: Hono;
  readonly clientId: string;
  readonly issuer: string;
  readonly kid: string;
  readonly jwks: { keys: JsonWebKey[] };

  private readonly privateKey: CryptoKey;
  private readonly codes = new Map<string, StubClaims>();

  private constructor(
    app: Hono,
    options: OAuthStubOptions,
    privateKey: CryptoKey,
    jwks: { keys: JsonWebKey[] },
  ) {
    this.app = app;
    this.clientId = options.clientId ?? 'test-client';
    this.issuer = options.issuer ?? 'https://accounts.google.com';
    this.kid = options.kid ?? 'test-key';
    this.privateKey = privateKey;
    this.jwks = jwks;
  }

  static async create(options: OAuthStubOptions = {}): Promise<OAuthStub> {
    const kid = options.kid ?? 'test-key';
    const keyPair = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;

    const exported = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
    const jwks = {
      keys: [{ ...exported, kid, alg: 'RS256', use: 'sig' } as unknown as JsonWebKey],
    };

    const app = new Hono();
    const stub = new OAuthStub(app, { ...options, kid }, keyPair.privateKey, jwks);

    app.get('/jwks', (c) => c.json(stub.jwks));
    app.get('/.well-known/jwks.json', (c) => c.json(stub.jwks));
    app.post('/token', async (c) => {
      const body = await c.req.parseBody();
      const code = typeof body.code === 'string' ? body.code : '';
      const claims = stub.codes.get(code);
      if (!claims) {
        return c.json({ error: 'invalid_grant' }, 400);
      }
      stub.codes.delete(code);
      return c.json({
        id_token: await stub.signIdToken(claims),
        access_token: 'stub-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
      });
    });

    return stub;
  }

  /** Registers a one-time authorization code that yields these claims. */
  issueCode(code: string, claims: StubClaims): void {
    this.codes.set(code, claims);
  }

  async signIdToken(claims: StubClaims): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: 'RS256', kid: this.kid, typ: 'JWT' };
    const payload = {
      iss: claims.iss ?? this.issuer,
      aud: claims.aud ?? this.clientId,
      iat: claims.iat ?? now,
      exp: claims.exp ?? now + 300,
      ...claims,
    };
    const signingInput = `${base64UrlEncodeBytes(encoder.encode(JSON.stringify(header)))}.${base64UrlEncodeBytes(encoder.encode(JSON.stringify(payload)))}`;
    const signature = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      this.privateKey,
      encoder.encode(signingInput),
    );
    return `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(signature))}`;
  }
}

export function createOAuthStub(options: OAuthStubOptions = {}): Promise<OAuthStub> {
  return OAuthStub.create(options);
}
