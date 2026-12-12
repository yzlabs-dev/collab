import { describe, expect, it } from 'vitest';
import { base64UrlToBytes, bytesToBase64Url } from '../../src/lib/push/encoding';
import { WebPushGateway, PUSH_TTL_SECONDS, type PushFetch } from '../../src/lib/push/gateway';

/**
 * RFC 8291 §5 example values (whitespace removed from the line-wrapped keys).
 * Used to prove the test’s independent decryption routine, then to prove the
 * gateway output decrypts with the same routine.
 */
const RFC_UA_PRIVATE = 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94';
const RFC_UA_PUBLIC =
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const RFC_AUTH = 'BTBZMqHH6r4Tts7J_aSIgg';
const RFC_PLAINTEXT = 'When I grow up, I want to be a watermelon';
const RFC_BODY =
  'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';

const VAPID = {
  subject: 'mailto:push@example.com',
  publicKey:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function info(label: string): Uint8Array<ArrayBuffer> {
  return concat(encoder.encode(label), new Uint8Array([0]));
}

async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  keyInfo: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: keyInfo },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** Decrypts one RFC 8188 aes128gcm record as the user agent would. */
async function decryptPushBody(
  body: Uint8Array,
  uaPrivateKey: string,
  uaPublicKey: string,
  authSecret: string,
): Promise<Uint8Array> {
  const salt = body.slice(0, 16);
  const idLength = body[20] ?? 0;
  const senderPublic = body.slice(21, 21 + idLength);
  const ciphertext = body.slice(21 + idLength);

  const uaPublicBytes = base64UrlToBytes(uaPublicKey);
  const uaPrivate = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      d: uaPrivateKey,
      x: bytesToBase64Url(uaPublicBytes.slice(1, 33)),
      y: bytesToBase64Url(uaPublicBytes.slice(33, 65)),
    },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits'],
  );
  const senderPublicKey = await crypto.subtle.importKey(
    'raw',
    senderPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  // workers-types spells ECDH's peer key `$public`; the runtime uses `public`.
  const ecdhParams = {
    name: 'ECDH',
    public: senderPublicKey,
  } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(ecdhParams, uaPrivate, 256));

  const keyInfo = concat(
    new TextEncoder().encode('WebPush: info'),
    new Uint8Array([0]),
    base64UrlToBytes(uaPublicKey),
    senderPublic,
  );
  const ikm = await hkdf(base64UrlToBytes(authSecret), sharedSecret, keyInfo, 32);
  const cek = await hkdf(salt, ikm, info('Content-Encoding: aes128gcm'), 16);
  const nonce = await hkdf(salt, ikm, info('Content-Encoding: nonce'), 12);

  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const padded = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aes, ciphertext),
  );
  let end = padded.length;
  while (end > 0 && padded[end - 1] === 0) {
    end -= 1;
  }
  if (end === 0 || padded[end - 1] !== 0x02) {
    throw new Error('Invalid padding delimiter');
  }
  return padded.slice(0, end - 1);
}

interface Captured {
  url: string;
  init: RequestInit;
}

function capturingFetch(captured: Captured[], status = 201): PushFetch {
  return async (input, init) => {
    captured.push({ url: String(input), init: init ?? {} });
    return { status };
  };
}

describe('Web Push encryption', () => {
  it('decrypts the RFC 8291 example to its plaintext', async () => {
    const plaintext = await decryptPushBody(
      base64UrlToBytes(RFC_BODY),
      RFC_UA_PRIVATE,
      RFC_UA_PUBLIC,
      RFC_AUTH,
    );
    expect(decoder.decode(plaintext)).toBe(RFC_PLAINTEXT);
  });

  it('produces an aes128gcm body the subscription can decrypt', async () => {
    const captured: Captured[] = [];
    const gateway = new WebPushGateway(VAPID, capturingFetch(captured, 201));
    const payload = JSON.stringify({
      v: 1,
      id: '01J0000000000000000000000A',
      title: 'Hello',
      body: 'World',
      url: '/',
      tag: 'dm:01J0000000000000000000000B',
      type: 'dm',
    });

    const result = await gateway.send(
      {
        endpoint: 'https://push.example.net/send/abc',
        p256dh: RFC_UA_PUBLIC,
        auth: RFC_AUTH,
      },
      payload,
    );

    expect(result).toEqual({ status: 201 });
    expect(captured).toHaveLength(1);
    const { url, init } = captured[0]!;
    expect(url).toBe('https://push.example.net/send/abc');
    expect(init.method).toBe('POST');
    const headers = new Headers(init.headers);
    expect(headers.get('content-encoding')).toBe('aes128gcm');
    expect(headers.get('ttl')).toBe(String(PUSH_TTL_SECONDS));
    expect(headers.get('urgency')).toBe('normal');
    expect(headers.get('content-type')).toBe('application/octet-stream');

    const body = init.body as Uint8Array;
    const decrypted = await decryptPushBody(body, RFC_UA_PRIVATE, RFC_UA_PUBLIC, RFC_AUTH);
    expect(decoder.decode(decrypted)).toBe(payload);
  });
});

describe('VAPID', () => {
  it('sends a signed ES256 JWT scoped to the endpoint origin', async () => {
    const captured: Captured[] = [];
    const gateway = new WebPushGateway(VAPID, capturingFetch(captured));
    await gateway.send(
      {
        endpoint: 'https://push.example.net/send/abc',
        p256dh: RFC_UA_PUBLIC,
        auth: RFC_AUTH,
      },
      '{}',
    );

    const authorization = new Headers(captured[0]!.init.headers).get('authorization');
    expect(authorization).toMatch(/^vapid t=[^,]+, k=.+$/);
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(authorization ?? '');
    expect(match).not.toBeNull();
    const [, token, key] = match!;
    expect(key).toBe(VAPID.publicKey);

    const [headerPart, payloadPart, signaturePart] = token!.split('.');
    expect(headerPart && payloadPart && signaturePart).toBeTruthy();
    const header = JSON.parse(decoder.decode(base64UrlToBytes(headerPart!))) as {
      alg: string;
      typ: string;
    };
    expect(header).toEqual({ alg: 'ES256', typ: 'JWT' });

    const claims = JSON.parse(decoder.decode(base64UrlToBytes(payloadPart!))) as {
      aud: string;
      exp: number;
      sub: string;
    };
    expect(claims.aud).toBe('https://push.example.net');
    expect(claims.sub).toBe(VAPID.subject);
    const now = Math.floor(Date.now() / 1000);
    expect(claims.exp).toBeGreaterThan(now + 11 * 60 * 60);
    expect(claims.exp).toBeLessThan(now + 13 * 60 * 60);

    const publicBytes = base64UrlToBytes(VAPID.publicKey);
    const verifyKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: bytesToBase64Url(publicBytes.slice(1, 33)),
        y: bytesToBase64Url(publicBytes.slice(33, 65)),
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyKey,
      base64UrlToBytes(signaturePart!),
      encoder.encode(`${headerPart}.${payloadPart}`),
    );
    expect(valid).toBe(true);
  });
});
