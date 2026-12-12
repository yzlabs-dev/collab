import { describe, expect, it } from 'vitest';
import { progressPercent } from '../src/services/tasks';

describe('task progress math', () => {
  it('is zero for an empty set', () => {
    expect(progressPercent(0, 0)).toBe(0);
  });

  it('rounds to the nearest integer percent', () => {
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(2, 3)).toBe(67);
    expect(progressPercent(1, 2)).toBe(50);
  });

  it('handles complete and partial sets', () => {
    expect(progressPercent(7, 7)).toBe(100);
    expect(progressPercent(0, 7)).toBe(0);
  });
});
