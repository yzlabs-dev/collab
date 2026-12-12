import {
  buildMentionToken,
  invalidMentionTokens,
  isMentionAllowed,
  parseMentionTokens,
  type MentionValidationContext,
} from '@collab/shared';
import { describe, expect, it } from 'vitest';

const ULID_A = '01HZZZZZZZZZZZZZZZZZZZZZZ1';
const ULID_B = '01HZZZZZZZZZZZZZZZZZZZZZZ2';

describe('parseMentionTokens', () => {
  it('parses typed and all tokens', () => {
    expect(
      parseMentionTokens(
        `hi <@user:${ULID_A}> and <@all>, see <@task:${ULID_B}>, <@milestone:${ULID_A}>, <@document:${ULID_B}>, <@note:${ULID_A}>`,
      ),
    ).toEqual([
      { type: 'user', id: ULID_A },
      { type: 'all', id: 'all' },
      { type: 'task', id: ULID_B },
      { type: 'milestone', id: ULID_A },
      { type: 'document', id: ULID_B },
      { type: 'note', id: ULID_A },
    ]);
  });

  it('drops malformed tokens and duplicates', () => {
    const result = parseMentionTokens(
      `<@user:not-a-ulid> <@wat:${ULID_A}> <@user:${ULID_A}> <@user:${ULID_A}> plain`,
    );
    expect(result).toEqual([{ type: 'user', id: ULID_A }]);
  });

  it('still parses token-like text inside code blocks (documented decision)', () => {
    expect(parseMentionTokens('```\n<@user:' + ULID_A + '>\n```')).toEqual([
      { type: 'user', id: ULID_A },
    ]);
  });
});

describe('mention tokens and validation matrix', () => {
  it('builds canonical tokens', () => {
    expect(buildMentionToken('user', ULID_A)).toBe(`<@user:${ULID_A}>`);
    expect(buildMentionToken('task', ULID_A)).toBe(`<@task:${ULID_A}>`);
    expect(buildMentionToken('all', 'all')).toBe('<@all>');
  });

  function context(overrides: Partial<MentionValidationContext> = {}): MentionValidationContext {
    return {
      surface: 'project_channel',
      memberCount: 3,
      targets: {
        [`user:${ULID_A}`]: { active: true, member: true },
        [`user:${ULID_B}`]: { active: true, member: false },
        [`task:${ULID_A}`]: { readableByEveryMember: true },
        [`task:${ULID_B}`]: { readableByEveryMember: false },
        [`note:${ULID_A}`]: { readableByEveryMember: true },
      },
      ...overrides,
    };
  }

  it('accepts active channel members and rejects outsiders or disabled users', () => {
    expect(isMentionAllowed({ type: 'user', id: ULID_A }, context())).toBe(true);
    expect(isMentionAllowed({ type: 'user', id: ULID_B }, context())).toBe(false);
    expect(
      isMentionAllowed(
        { type: 'user', id: ULID_A },
        context({ targets: { [`user:${ULID_A}`]: { active: false, member: true } } }),
      ),
    ).toBe(false);
  });

  it('allows @all only in group channels with at least two members', () => {
    expect(isMentionAllowed({ type: 'all', id: 'all' }, context())).toBe(true);
    expect(
      isMentionAllowed({ type: 'all', id: 'all' }, context({ surface: 'dm', memberCount: 2 })),
    ).toBe(false);
    expect(
      isMentionAllowed(
        { type: 'all', id: 'all' },
        context({ surface: 'task_comment', memberCount: 4 }),
      ),
    ).toBe(false);
    expect(isMentionAllowed({ type: 'all', id: 'all' }, context({ memberCount: 1 }))).toBe(false);
  });

  it('requires every channel member to be able to read item mentions', () => {
    expect(isMentionAllowed({ type: 'task', id: ULID_A }, context())).toBe(true);
    expect(isMentionAllowed({ type: 'task', id: ULID_B }, context())).toBe(false);
    expect(isMentionAllowed({ type: 'milestone', id: ULID_A }, context())).toBe(false);
    expect(
      isMentionAllowed(
        { type: 'note', id: ULID_A },
        context({ surface: 'workspace_channel', targets: {} }),
      ),
    ).toBe(false);
    expect(
      isMentionAllowed(
        { type: 'task', id: ULID_A },
        context({
          targets: { [`task:${ULID_A}`]: { readableByEveryMember: true } },
        }),
      ),
    ).toBe(true);
  });

  it('returns only the rejected tokens in first-seen order', () => {
    const tokens = [
      { type: 'user' as const, id: ULID_A },
      { type: 'user' as const, id: ULID_B },
      { type: 'task' as const, id: ULID_B },
      { type: 'note' as const, id: ULID_A },
    ];
    expect(invalidMentionTokens(tokens, context())).toEqual([
      { type: 'user', id: ULID_B },
      { type: 'task', id: ULID_B },
    ]);
  });
});
