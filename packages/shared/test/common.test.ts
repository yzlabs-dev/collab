import { describe, expect, it } from 'vitest';
import { DateOnly, Email, UnixMs, UserSummaryDto } from '../src/schemas/common';
import { PageQuery, pageSchema } from '../src/pagination';
import { formatDateOnly, now, parseDateOnly } from '../src/time';

describe('Email', () => {
  it('trims and lowercases', () => {
    expect(Email.parse('  User@Example.COM  ')).toBe('user@example.com');
  });

  it('rejects malformed addresses', () => {
    expect(Email.safeParse('not-an-email').success).toBe(false);
    expect(Email.safeParse('user@').success).toBe(false);
  });
});

describe('DateOnly', () => {
  it('accepts real calendar dates', () => {
    expect(DateOnly.parse('2024-02-29')).toBe('2024-02-29');
    expect(DateOnly.parse('2026-12-12')).toBe('2026-12-12');
  });

  it('rejects impossible or malformed dates', () => {
    expect(DateOnly.safeParse('2023-02-29').success).toBe(false);
    expect(DateOnly.safeParse('2024-13-01').success).toBe(false);
    expect(DateOnly.safeParse('2024-00-10').success).toBe(false);
    expect(DateOnly.safeParse('2024-1-01').success).toBe(false);
    expect(DateOnly.safeParse('2024-01-32').success).toBe(false);
  });

  it('parses to UTC midnight and formats back', () => {
    expect(parseDateOnly('1970-01-01')).toBe(0);
    expect(parseDateOnly('2024-02-29')).toBe(Date.UTC(2024, 1, 29));
    expect(formatDateOnly(Date.UTC(2024, 1, 29, 23, 59))).toBe('2024-02-29');
    expect(() => parseDateOnly('2023-02-29')).toThrow(RangeError);
  });
});

describe('UnixMs', () => {
  it('requires integer milliseconds', () => {
    expect(UnixMs.parse(1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(UnixMs.safeParse(1.5).success).toBe(false);
    expect(UnixMs.safeParse(-1).success).toBe(false);
  });
});

describe('UserSummaryDto', () => {
  it('accepts nullable avatars', () => {
    const user = { id: '01ARZ3NDEKTSV4RRFFQ69G5FAV', name: 'Ada', avatarUrl: null };
    expect(UserSummaryDto.parse(user)).toEqual(user);
    expect(UserSummaryDto.safeParse({ ...user, name: '' }).success).toBe(false);
  });
});

describe('pagination', () => {
  it('defaults and coerces limit', () => {
    expect(PageQuery.parse({})).toEqual({ limit: 50 });
    expect(PageQuery.parse({ limit: '10' })).toEqual({ limit: 10 });
  });

  it('enforces the limit bounds and ULID cursors', () => {
    expect(PageQuery.safeParse({ limit: '0' }).success).toBe(false);
    expect(PageQuery.safeParse({ limit: '101' }).success).toBe(false);
    expect(PageQuery.safeParse({ cursor: 'nope' }).success).toBe(false);
    expect(PageQuery.parse({ cursor: '01ARZ3NDEKTSV4RRFFQ69G5FAV' }).cursor).toBe(
      '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    );
  });

  it('builds a page schema', () => {
    const schema = pageSchema(UnixMs);
    expect(schema.parse({ items: [1], nextCursor: null })).toEqual({
      items: [1],
      nextCursor: null,
    });
  });
});

describe('now', () => {
  it('uses the injected clock', () => {
    expect(now(() => 123)).toBe(123);
  });
});
