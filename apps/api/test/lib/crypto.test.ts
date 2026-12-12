import { describe, expect, it } from 'vitest';
import {
  constantTimeEqual,
  randomToken,
  sha256Hex,
  signHmac,
  verifyHmac,
} from '../../src/lib/crypto';

describe('crypto helpers', () => {
  it('hash matches the SHA-256 test vector', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('produces URL-safe random tokens of the requested size', () => {
    const token = randomToken(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken(32)).not.toBe(token);
    expect(() => randomToken(8)).toThrow(/at least 16 bytes/);
  });

  it('compares strings without early exit semantics', () => {
    expect(constantTimeEqual('same', 'same')).toBe(true);
    expect(constantTimeEqual('same', 'samf')).toBe(false);
    expect(constantTimeEqual('short', 'longer')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
  });

  it('signs and verifies HMAC payloads, rejecting tampering', async () => {
    const signature = await signHmac('state-payload', 'secret');
    expect(await verifyHmac('state-payload', signature, 'secret')).toBe(true);
    expect(await verifyHmac('state-payload', signature, 'other-secret')).toBe(false);
    expect(await verifyHmac('state-payloaX', signature, 'secret')).toBe(false);
  });
});
