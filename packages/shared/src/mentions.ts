/**
 * Mention token parser shared by chat messages and task comments.
 *
 * Tokens are `<@user:ULID>`, `<@all>`, `<@task:ULID>`, `<@milestone:ULID>`,
 * `<@document:ULID>` and `<@note:ULID>`.
 *
 * Decision: tokens inside Markdown code blocks or inline code are still parsed.
 * The body is plain text with a Markdown *subset* rendered later, and treating
 * code blocks differently would make storage depend on the renderer. Authors
 * who need a literal token can still write it as text, but it will be stored
 * and later rendered as a chip.
 */
export const MENTION_TYPES = ['user', 'all', 'task', 'milestone', 'document', 'note'] as const;
export type MentionType = (typeof MENTION_TYPES)[number];

export interface MentionToken {
  type: MentionType;
  /** ULID for typed tokens; `all` for `<@all>`. */
  id: string;
}

const ULID = '[0-9A-HJKMNP-TV-Z]{26}';
const TOKEN = new RegExp(`<@(user|task|milestone|document|note):(${ULID})>|<@all>`, 'g');

/** Returns unique tokens in first-seen order. Malformed tokens are ignored. */
export function parseMentionTokens(body: string): MentionToken[] {
  const seen = new Set<string>();
  const tokens: MentionToken[] = [];
  for (const match of body.matchAll(TOKEN)) {
    const token: MentionToken = match[1]
      ? { type: match[1] as MentionType, id: match[2]! }
      : { type: 'all', id: 'all' };
    const key = `${token.type}:${token.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tokens.push(token);
  }
  return tokens;
}
