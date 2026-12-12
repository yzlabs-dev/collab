import { commands, findCommand, parseTaskArgs } from '@collab/shared';
import { describe, expect, it } from 'vitest';

const ULID = '01HZZZZZZZZZZZZZZZZZZZZZZ1';
const BASE = { now: Date.UTC(2026, 11, 13, 12, 0, 0), timeZone: 'UTC' };

function parse(raw: string, context = BASE) {
  return parseTaskArgs(raw, context);
}

describe('/task parser', () => {
  it('parses a title with every option in any order', () => {
    expect(parse(`Ship release <@user:${ULID}> p:high due:2026-12-24`)).toEqual({
      ok: true,
      args: {
        title: 'Ship release',
        assigneeId: ULID,
        dueDate: '2026-12-24',
        priority: 'high',
      },
    });
    expect(parse('Fix banner due:today p:low')).toEqual({
      ok: true,
      args: { title: 'Fix banner', assigneeId: null, dueDate: '2026-12-13', priority: 'low' },
    });
  });

  it('leaves omitted options null so the API defaults apply', () => {
    expect(parse('Write the proposal')).toEqual({
      ok: true,
      args: { title: 'Write the proposal', assigneeId: null, dueDate: null, priority: null },
    });
  });

  it('resolves relative dates in the invoker timezone', () => {
    const instant = Date.UTC(2026, 11, 13, 23, 30, 0);
    expect(parse('Boundary due:today', { now: instant, timeZone: 'America/Los_Angeles' })).toEqual({
      ok: true,
      args: {
        title: 'Boundary',
        assigneeId: null,
        dueDate: '2026-12-13',
        priority: null,
      },
    });
    expect(parse('Boundary due:today', { now: instant, timeZone: 'Asia/Tokyo' })).toEqual({
      ok: true,
      args: {
        title: 'Boundary',
        assigneeId: null,
        dueDate: '2026-12-14',
        priority: null,
      },
    });
  });

  it('adds relative days across month and DST boundaries', () => {
    expect(
      parse('Month end due:+3d', { now: Date.UTC(2026, 11, 30, 23, 0), timeZone: 'UTC' }),
    ).toEqual({
      ok: true,
      args: {
        title: 'Month end',
        assigneeId: null,
        dueDate: '2027-01-02',
        priority: null,
      },
    });
    expect(
      parse('Dst due:tomorrow', {
        now: Date.UTC(2026, 2, 7, 12, 0),
        timeZone: 'America/New_York',
      }),
    ).toEqual({
      ok: true,
      args: {
        title: 'Dst',
        assigneeId: null,
        dueDate: '2026-03-08',
        priority: null,
      },
    });
  });

  it('falls back to UTC for an invalid timezone instead of throwing', () => {
    expect(parse('Fallback due:today', { now: BASE.now, timeZone: 'Not/AZone' })).toEqual({
      ok: true,
      args: {
        title: 'Fallback',
        assigneeId: null,
        dueDate: '2026-12-13',
        priority: null,
      },
    });
  });

  it.each([
    ['', 'Add a task title'],
    ['due:tomorrow', 'Add a task title'],
    ['Task due:2026-02-30', 'due: expects a valid date'],
    ['Task due:soon', 'due: expects a valid date'],
    ['Task due:+0d', 'at least one day'],
    ['Task due:', 'due: expects a date'],
    ['Task p:critical', 'p: expects urgent'],
    ['Task p:', 'p: expects urgent'],
    ['Task due:today due:tomorrow', 'only be specified once'],
    ['Task p:high p:low', 'only be specified once'],
    [`Task <@user:${ULID}> <@user:${ULID}>`, 'Mention at most one assignee'],
    ['Task <@user:not-a-ulid>', 'assignee mention is malformed'],
    ['Task <@task:01HZZZZZZZZZZZZZZZZZZZZZZ1>', 'Only a user mention'],
    ['Task <@all>', 'Only a user mention'],
  ])('rejects %j deterministically', (raw, message) => {
    const result = parse(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain(message);
  });

  it('registers /task for every channel kind', () => {
    expect(findCommand('task')).toBe(commands[0]);
    expect(findCommand('task')?.availableIn).toEqual(['project', 'workspace', 'dm', 'side']);
    expect(findCommand('nope')).toBeUndefined();
  });
});
