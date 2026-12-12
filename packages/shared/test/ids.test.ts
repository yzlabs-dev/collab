import { describe, expect, it } from 'vitest';
import { createIdGenerator, isUlid } from '../src/ids';

const zeroBytes = (): Uint8Array => new Uint8Array(10);

describe('createIdGenerator', () => {
  it('generates canonical ULIDs', () => {
    const generator = createIdGenerator();
    const id = generator.ulid();
    expect(id).toHaveLength(26);
    expect(isUlid(id)).toBe(true);
  });

  it('is strictly increasing within the same millisecond', () => {
    const generator = createIdGenerator({
      now: () => 1_700_000_000_000,
      randomBytes: zeroBytes,
    });

    const ids = Array.from({ length: 2_000 }, () => generator.ulid());
    expect(new Set(ids).size).toBe(ids.length);
    for (let index = 1; index < ids.length; index += 1) {
      expect(ids[index]! > ids[index - 1]!).toBe(true);
    }
  });

  it('remains increasing when the clock moves backwards', () => {
    const times = [1_700_000_000_000, 1_600_000_000_000];
    const generator = createIdGenerator({
      now: () => times.shift() ?? 1_600_000_000_000,
      randomBytes: zeroBytes,
    });

    const first = generator.ulid();
    const second = generator.ulid();
    expect(second > first).toBe(true);
  });

  it('advances the timestamp when 80 bits of randomness overflow', () => {
    const generator = createIdGenerator({
      now: () => 1_700_000_000_000,
      randomBytes: () => new Uint8Array(10).fill(0xff),
    });

    const first = generator.ulid();
    const second = generator.ulid();
    expect(second > first).toBe(true);
  });

  it('rejects a randomness source with the wrong length', () => {
    const generator = createIdGenerator({ randomBytes: () => new Uint8Array(4) });
    expect(() => generator.ulid()).toThrow(TypeError);
  });
});

describe('isUlid', () => {
  it('accepts canonical ULIDs and rejects others', () => {
    expect(isUlid('01ARZ3NDEKTSV4RRFFQ69G5FAV')).toBe(true);
    expect(isUlid('01arz3ndektsv4rrffq69g5fav')).toBe(false);
    expect(isUlid('81ARZ3NDEKTSV4RRFFQ69G5FAV')).toBe(false);
    expect(isUlid('01ARZ3NDEKTSV4RRFFQ69G5FA')).toBe(false);
    expect(isUlid(123)).toBe(false);
  });
});
