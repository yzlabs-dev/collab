import { describe, expect, it } from 'vitest';
import { positionBetween } from '../src/fractional-index';

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

describe('positionBetween', () => {
  it('returns a bounded position when both sides are null', () => {
    const position = positionBetween(null, null);
    expect(position).not.toBe('');
    expect(position).toBe(positionBetween(null, null));
  });

  it('returns keys strictly between its bounds', () => {
    const a = positionBetween(null, null);
    const b = positionBetween(a, null);
    const middle = positionBetween(a, b);

    expect(middle > a).toBe(true);
    expect(middle < b).toBe(true);
    expect(positionBetween(null, a) < a).toBe(true);
  });

  it('rejects unordered or invalid bounds', () => {
    const key = positionBetween(null, null);
    expect(() => positionBetween(key, key)).toThrow(RangeError);
    expect(() => positionBetween('b', 'a')).toThrow(RangeError);
    expect(() => positionBetween('!', null)).toThrow(RangeError);
    expect(() => positionBetween(null, '0')).toThrow(RangeError);
  });

  it('stays ordered through 1,000 inserts into the same gap', () => {
    let lower: string | null = null;
    const upper: string = positionBetween(null, null);

    for (let iteration = 0; iteration < 1_000; iteration += 1) {
      const position = positionBetween(lower, upper);
      expect(position < upper).toBe(true);
      expect(lower === null || position > lower).toBe(true);
      lower = position;
    }

    expect(lower! < upper!).toBe(true);
  });

  it('keeps a list sorted for random insertion order', () => {
    const random = mulberry32(0xc0ffee);
    const positions: string[] = [];
    const items = 500;

    for (let iteration = 0; iteration < items; iteration += 1) {
      const gap = Math.floor(random() * (positions.length + 1));
      const before = gap === 0 ? null : positions[gap - 1]!;
      const after = gap === positions.length ? null : positions[gap]!;
      const position = positionBetween(before, after);

      if (before !== null) {
        expect(position > before).toBe(true);
      }
      if (after !== null) {
        expect(position < after).toBe(true);
      }

      positions.splice(gap, 0, position);
    }

    expect(positions).toHaveLength(items);
    for (let index = 1; index < positions.length; index += 1) {
      expect(positions[index]! > positions[index - 1]!).toBe(true);
    }
  });
});
