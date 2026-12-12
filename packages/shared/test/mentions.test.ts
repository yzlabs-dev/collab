import { parseMentionTokens } from '@collab/shared';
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
