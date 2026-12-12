import { describe, expect, it } from 'vitest';
import {
  eventSegmentForDay,
  formatDateKey,
  layoutDayColumns,
  localToUtc,
  monthMatrix,
  shiftMonthKey,
  startOfZonedDay,
  visibleRange,
  zonedDateKey,
  zonedParts,
} from '$lib/features/calendar/time';

describe('calendar layout', () => {
  it('puts overlapping events in side-by-side columns', () => {
    const result = layoutDayColumns([
      { id: 'a', startMin: 540, endMin: 600 },
      { id: 'b', startMin: 570, endMin: 630 },
    ]);

    expect(result.map((item) => [item.id, item.column, item.columns])).toEqual([
      ['a', 0, 2],
      ['b', 1, 2],
    ]);
  });

  it('keeps non-overlapping and touching events at full width', () => {
    const result = layoutDayColumns([
      { id: 'a', startMin: 540, endMin: 600 },
      { id: 'b', startMin: 600, endMin: 660 },
      { id: 'c', startMin: 700, endMin: 720 },
    ]);

    expect(result.every((item) => item.column === 0 && item.columns === 1)).toBe(true);
  });

  it('reuses a column when the previous event in it has ended', () => {
    const result = layoutDayColumns([
      { id: 'long', startMin: 540, endMin: 720 },
      { id: 'first', startMin: 540, endMin: 600 },
      { id: 'second', startMin: 600, endMin: 660 },
      { id: 'third', startMin: 660, endMin: 720 },
    ]);

    expect(result.map((item) => [item.id, item.column, item.columns])).toEqual([
      ['first', 0, 2],
      ['long', 1, 2],
      ['second', 0, 2],
      ['third', 0, 2],
    ]);
  });

  it('counts a three-way overlap', () => {
    const result = layoutDayColumns([
      { id: 'a', startMin: 540, endMin: 720 },
      { id: 'b', startMin: 540, endMin: 600 },
      { id: 'c', startMin: 550, endMin: 560 },
    ]);

    expect(result.find((item) => item.id === 'c')?.columns).toBe(3);
  });

  it('keeps independent clusters separate', () => {
    const result = layoutDayColumns([
      { id: 'a', startMin: 540, endMin: 600 },
      { id: 'b', startMin: 570, endMin: 630 },
      { id: 'c', startMin: 800, endMin: 860 },
    ]);

    expect(result.find((item) => item.id === 'c')?.columns).toBe(1);
  });
});

describe('timezone arithmetic', () => {
  it('maps spring-forward wall time to the correct instant', () => {
    const instant = localToUtc(2026, 3, 29, 3, 30, 0, 0, 'Europe/Berlin');
    expect(instant).toBe(Date.UTC(2026, 2, 29, 1, 30));
    expect(zonedParts(instant, 'Europe/Berlin')).toMatchObject({ hour: 3, minute: 30 });
  });

  it('renders a DST-boundary timed event at its local time', () => {
    const event = {
      startsAt: Date.UTC(2026, 2, 29, 1, 30),
      endsAt: Date.UTC(2026, 2, 29, 2, 30),
    };
    const segment = eventSegmentForDay(event, '2026-03-29', 'Europe/Berlin');

    expect(zonedDateKey(event.startsAt, 'Europe/Berlin')).toBe('2026-03-29');
    expect(segment).toEqual({ startMin: 210, endMin: 270 });
  });

  it('resolves ambiguous fall-back wall time consistently', () => {
    const instant = localToUtc(2026, 10, 25, 2, 30, 0, 0, 'Europe/Berlin');
    expect(zonedParts(instant, 'Europe/Berlin')).toMatchObject({
      day: 25,
      hour: 2,
      minute: 30,
    });
    expect(zonedDateKey(instant, 'Europe/Berlin')).toBe('2026-10-25');
  });

  it('starts the local day on the DST transition instant, not a fixed UTC hour', () => {
    expect(startOfZonedDay('2026-03-29', 'Europe/Berlin')).toBe(Date.UTC(2026, 2, 28, 23));
    expect(startOfZonedDay('2026-03-29', 'America/New_York')).toBe(Date.UTC(2026, 2, 29, 4));
  });

  it('groups a cross-midnight event into both local days', () => {
    const event = {
      startsAt: Date.UTC(2026, 0, 15, 23, 30),
      endsAt: Date.UTC(2026, 0, 16, 0, 30),
    };

    expect(eventSegmentForDay(event, '2026-01-15', 'UTC')).toEqual({
      startMin: 1410,
      endMin: 1440,
    });
    expect(eventSegmentForDay(event, '2026-01-16', 'UTC')).toEqual({
      startMin: 0,
      endMin: 30,
    });
  });
});

describe('calendar ranges', () => {
  it('builds a six-week Monday-first month matrix', () => {
    const matrix = monthMatrix('2026-01-15');

    expect(matrix).toHaveLength(6);
    expect(matrix.every((week) => week.length === 7)).toBe(true);
    expect(matrix[0]?.[0]).toBe('2025-12-29');
    expect(matrix[5]?.[6]).toBe('2026-02-08');
  });

  it('fetches the visible week range inclusively', () => {
    const range = visibleRange('week', '2026-01-15', 'UTC');

    expect(range.startKey).toBe('2026-01-12');
    expect(range.endKey).toBe('2026-01-18');
    expect(range.from).toBe(Date.UTC(2026, 0, 12));
    expect(range.to).toBe(Date.UTC(2026, 0, 18, 23, 59, 59, 999));
  });

  it('clamps month shifts to the target month length', () => {
    expect(shiftMonthKey('2026-01-31', 1)).toBe('2026-02-28');
    expect(shiftMonthKey('2024-01-31', 1)).toBe('2024-02-29');
    expect(shiftMonthKey('2026-03-15', -1)).toBe('2026-02-15');
  });

  it('formats a date-only key without timezone drift', () => {
    expect(formatDateKey('2026-01-01', { month: 'short', day: 'numeric', year: 'numeric' })).toBe(
      'Jan 1, 2026',
    );
  });
});
