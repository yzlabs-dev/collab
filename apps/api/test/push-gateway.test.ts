import { describe, expect, it } from 'vitest';
import { WebPushGateway } from '../src/lib/push/gateway';

/** A browser-valid subscription: uncompressed P-256 point plus 16-byte auth. */
async function browserSubscription() {
  const keys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair;
  const exported = (await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer;
  const raw = new Uint8Array(exported);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const b64u = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
  return { p256dh: b64u(raw), auth: b64u(auth) };
}

async function vapidKeys() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  const exported = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  const raw = new Uint8Array(exported);
  return {
    subject: 'mailto:test@example.com',
    publicKey: Buffer.from(raw).toString('base64url'),
    privateKey: jwk.d as string,
  };
}

describe('WebPushGateway', () => {
  it('invokes fetch without a receiver, so Workers does not throw Illegal invocation', async () => {
    const subscription = await browserSubscription();
    const vapid = await vapidKeys();
    let calls = 0;

    const gateway = new WebPushGateway(vapid, async function (this: unknown) {
      calls += 1;
      // A method call would bind the gateway instance here.
      expect(this).toBeUndefined();
      return { status: 201 };
    });

    const result = await gateway.send(
      { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', ...subscription },
      JSON.stringify({ title: 'Hi' }),
    );

    expect(result).toEqual({ status: 201 });
    expect(calls).toBe(1);
  });

  it('passes the push service status through unchanged', async () => {
    const subscription = await browserSubscription();
    const vapid = await vapidKeys();
    const gateway = new WebPushGateway(vapid, async () => ({ status: 410 }));

    const result = await gateway.send(
      { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', ...subscription },
      'payload',
    );

    expect(result).toEqual({ status: 410 });
  });
});
