import { z } from 'zod';

const ULID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ULID_LENGTH = 26;
const RANDOM_BITS = 80n;
const MAX_RANDOM = (1n << RANDOM_BITS) - 1n;
const MAX_TIME_EXCLUSIVE = 1n << 48n;
const ULID_PATTERN = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

/** Canonical uppercase ULID string (26 Crockford base32 characters). */
export const Ulid = z.string().regex(ULID_PATTERN, 'Invalid ULID');
export type Ulid = z.infer<typeof Ulid>;

/** Type guard for a canonical ULID string. */
export function isUlid(value: unknown): value is Ulid {
  return typeof value === 'string' && ULID_PATTERN.test(value);
}

/** Source of 80 bits of randomness. Injectable for tests. */
export type RandomBytes = (length: number) => Uint8Array;

export interface IdGenerator {
  /** Returns a new ULID, strictly increasing relative to the previous call. */
  ulid(): Ulid;
}

export interface IdGeneratorOptions {
  /** Millisecond clock. Defaults to `Date.now`. */
  now?: () => number;
  /** Randomness source. Defaults to Web Crypto `getRandomValues`. */
  randomBytes?: RandomBytes;
}

interface CryptoLike {
  getRandomValues<T extends ArrayBufferView>(array: T): T;
}

const defaultRandomBytes: RandomBytes = (length) => {
  const bytes = new Uint8Array(length);
  const crypto = (globalThis as typeof globalThis & { crypto?: CryptoLike }).crypto;
  if (typeof crypto?.getRandomValues !== 'function') {
    throw new Error('Web Crypto getRandomValues is not available');
  }
  crypto.getRandomValues(bytes);
  return bytes;
};

function bytesToBigInt(bytes: Uint8Array): bigint {
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }
  return value;
}

function encodeUlid(time: bigint, random: bigint): Ulid {
  let value = (time << RANDOM_BITS) | random;
  let encoded = '';
  for (let index = 0; index < ULID_LENGTH; index += 1) {
    encoded = (ULID_ALPHABET[Number(value & 31n)] ?? '0') + encoded;
    value >>= 5n;
  }
  return encoded;
}

/**
 * Creates a monotonic ULID generator.
 *
 * Within the same millisecond the random component is incremented, so ids are
 * strictly increasing. If the clock moves backwards, the last timestamp is
 * reused. An 80-bit randomness overflow advances the timestamp by one
 * millisecond and draws fresh randomness.
 */
export function createIdGenerator(options: IdGeneratorOptions = {}): IdGenerator {
  const clock = options.now ?? (() => Date.now());
  const source = options.randomBytes ?? defaultRandomBytes;
  let lastTime = -1;
  let lastRandom = 0n;

  function drawRandom(): bigint {
    const bytes = source(10);
    if (!(bytes instanceof Uint8Array) || bytes.length !== 10) {
      throw new TypeError('randomBytes must return exactly 10 bytes');
    }
    return bytesToBigInt(bytes);
  }

  return {
    ulid() {
      const raw = Math.floor(clock());
      if (!Number.isSafeInteger(raw) || raw < 0) {
        throw new RangeError('ULID clock must return a non-negative integer');
      }

      let time = Math.max(raw, lastTime);
      let random: bigint;

      if (time === lastTime) {
        if (lastRandom === MAX_RANDOM) {
          time = lastTime + 1;
          random = drawRandom();
        } else {
          random = lastRandom + 1n;
        }
      } else {
        random = drawRandom();
      }

      const timestamp = BigInt(time);
      if (timestamp >= MAX_TIME_EXCLUSIVE) {
        throw new RangeError('ULID timestamp out of range');
      }

      lastTime = time;
      lastRandom = random;
      return encodeUlid(timestamp, random);
    },
  };
}
