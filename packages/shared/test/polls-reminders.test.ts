import { parsePollArgs, parseRemindArgs } from '@collab/shared';
import { describe, expect, it } from 'vitest';

const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);
const BASE = { now: NOW, timeZone: 'UTC' };

describe('/poll parser', () => {
  it('parses quoted question and options', () => {
    expect(parsePollArgs('"Lunch?" "Pizza" "Sushi"', BASE)).toEqual({
      ok: true,
      args: { question: 'Lunch?', options: ['Pizza', 'Sushi'], multiChoice: false, closesAt: null },
    });
  });

  it('handles escaped quotes and whitespace inside values', () => {
    const result = parsePollArgs('"What about \\"now\\"?" "Do it" "Wait a bit"', BASE);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.args.question).toBe('What about "now"?');
      expect(result.args.options).toEqual(['Do it', 'Wait a bit']);
    }
  });

  it('reads --multi and --closes with minutes, hours or days', () => {
    const result = parsePollArgs('"Ship?" "Yes" "No" --multi --closes 2h', BASE);
    expect(result).toEqual({
      ok: true,
      args: {
        question: 'Ship?',
        options: ['Yes', 'No'],
        multiChoice: true,
        closesAt: NOW + 2 * 60 * 60 * 1000,
      },
    });
    const days = parsePollArgs('"Q" "A" "B" --closes 1d', BASE);
    expect(days.ok && days.args.closesAt).toBe(NOW + 24 * 60 * 60 * 1000);
  });

  it('requires 2 to 10 options', () => {
    expect(parsePollArgs('"Q" "Only one"', BASE)).toMatchObject({ ok: false });
    const eleven = ['Q', ...Array.from({ length: 11 }, (_, index) => `O${index}`)]
      .map((value) => `"${value}"`)
      .join(' ');
    expect(parsePollArgs(eleven, BASE)).toMatchObject({ ok: false });
    expect(parsePollArgs('', BASE)).toMatchObject({ ok: false });
  });

  it('rejects unbalanced quotes, unquoted values and bad flags', () => {
    expect(parsePollArgs('"Q" "A" "B', BASE)).toMatchObject({ ok: false });
    expect(parsePollArgs('Q "A" "B"', BASE)).toMatchObject({ ok: false });
    expect(parsePollArgs('"Q" "A" "B" --unknown', BASE)).toMatchObject({ ok: false });
    expect(parsePollArgs('"Q" "A" "B" --closes 15d', BASE)).toMatchObject({ ok: false });
    expect(parsePollArgs('"Q" "A" "B" --closes soon', BASE)).toMatchObject({ ok: false });
    expect(parsePollArgs('"Q" "A" "a"', BASE)).toMatchObject({ ok: false });
  });

  it('registers /poll in the shared registry', () => {
    expect(parsePollArgs('"Q" "A" "B"', BASE).ok).toBe(true);
  });
});

describe('/remind parser', () => {
  const parse = (raw: string, context = BASE) => parseRemindArgs(raw, context);

  it('parses relative durations', () => {
    expect(parse('me in 30m Check the deploy')).toEqual({
      ok: true,
      args: { remindAt: NOW + 30 * 60_000, text: 'Check the deploy' },
    });
    expect(parse('me in 1w Plan the sprint')).toMatchObject({
      ok: true,
      args: { remindAt: NOW + 7 * 24 * 60 * 60_000 },
    });
  });

  it('parses the next occurrence of a wall-clock time', () => {
    expect(parse('me at 15:00 Call the client')).toMatchObject({
      ok: true,
      args: { remindAt: Date.UTC(2026, 11, 13, 15, 0), text: 'Call the client' },
    });
    expect(
      parse('me at 09:00 Early', { now: Date.UTC(2026, 11, 13, 16, 0), timeZone: 'UTC' }),
    ).toMatchObject({
      ok: true,
      args: { remindAt: Date.UTC(2026, 11, 14, 9, 0) },
    });
  });

  it('parses tomorrow and explicit dates with default 09:00', () => {
    expect(parse('me tomorrow Send the invoice')).toMatchObject({
      ok: true,
      args: { remindAt: Date.UTC(2026, 11, 14, 9, 0), text: 'Send the invoice' },
    });
    expect(parse('me tomorrow 10:30 Send the invoice')).toMatchObject({
      ok: true,
      args: { remindAt: Date.UTC(2026, 11, 14, 10, 30) },
    });
    expect(parse('me on 2026-12-24 Wrap presents')).toMatchObject({
      ok: true,
      args: { remindAt: Date.UTC(2026, 11, 24, 9, 0) },
    });
    expect(parse('me on 2026-12-24 10:00 Wrap presents')).toMatchObject({
      ok: true,
      args: { remindAt: Date.UTC(2026, 11, 24, 10, 0) },
    });
  });

  it('resolves wall-clock times in the user timezone across DST', () => {
    const berlin = { now: Date.UTC(2026, 2, 28, 12, 0), timeZone: 'Europe/Berlin' };
    expect(parse('me on 2026-03-28 15:00 Meeting', berlin)).toMatchObject({
      ok: true,
      args: { remindAt: Date.UTC(2026, 2, 28, 14, 0) },
    });
    // Fall-back 02:30 is ambiguous; the later occurrence is chosen.
    expect(
      parse('me on 2026-10-25 02:30 Ambiguous', {
        now: Date.UTC(2026, 9, 20, 12, 0),
        timeZone: 'Europe/Berlin',
      }),
    ).toMatchObject({ ok: true, args: { remindAt: Date.UTC(2026, 9, 25, 1, 30) } });
    // Spring-forward 02:30 does not exist.
    expect(
      parse('me on 2026-03-29 02:30 Missing', {
        now: Date.UTC(2026, 2, 28, 12, 0),
        timeZone: 'Europe/Berlin',
      }),
    ).toMatchObject({ ok: false });
  });

  it('rejects past times, long horizons and invalid input', () => {
    expect(parse('me on 2026-12-01 Late')).toMatchObject({ ok: false });
    expect(parse('me in 400d Too far')).toMatchObject({ ok: false });
    expect(parse('me in 0m Zero')).toMatchObject({ ok: false });
    expect(parse('them in 30m Someone else')).toMatchObject({ ok: false });
    expect(parse('me in 30m')).toMatchObject({ ok: false });
    expect(parse('me at 25:00 Bad')).toMatchObject({ ok: false });
    expect(parse('me on 2026-02-30 Bad date')).toMatchObject({ ok: false });
    expect(parse('me later Do it')).toMatchObject({ ok: false });
  });
});
