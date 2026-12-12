import { z } from 'zod';
import { Ulid } from './ids';

/**
 * Mention token parser, builder and validation matrix shared by chat messages,
 * task comments and the web autocomplete.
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

/** Mention types that point at a readable project item. */
export const MENTION_ITEM_TYPES = ['task', 'milestone', 'document', 'note'] as const;
export type MentionItemType = (typeof MENTION_ITEM_TYPES)[number];

export const ALL_MENTION_ID = 'all';

export interface MentionToken {
  type: MentionType;
  /** ULID for typed tokens; `all` for `<@all>`. */
  id: string;
}

const ULID = '[0-9A-HJKMNP-TV-Z]{26}';
const TOKEN_SOURCE = `<@(user|task|milestone|document|note):(${ULID})>|<@all>`;
const TOKEN = new RegExp(TOKEN_SOURCE, 'g');

/** A fresh global regex over the canonical token grammar. */
export function mentionTokenRegex(): RegExp {
  return new RegExp(TOKEN_SOURCE, 'g');
}

/** Canonical inline token for a mention. */
export function buildMentionToken(type: MentionType, id: string): string {
  return type === 'all' ? '<@all>' : `<@${type}:${id}>`;
}

/** Stable cache key for a mention target. */
export function mentionKey(type: MentionType, id: string): string {
  return type === 'all' ? `${type}:${ALL_MENTION_ID}` : `${type}:${id}`;
}

/** Returns unique tokens in first-seen order. Malformed tokens are ignored. */
export function parseMentionTokens(body: string): MentionToken[] {
  const seen = new Set<string>();
  const tokens: MentionToken[] = [];
  for (const match of body.matchAll(TOKEN)) {
    const token: MentionToken = match[1]
      ? { type: match[1] as MentionType, id: match[2]! }
      : { type: 'all', id: ALL_MENTION_ID };
    const key = mentionKey(token.type, token.id);
    if (seen.has(key)) continue;
    seen.add(key);
    tokens.push(token);
  }
  return tokens;
}

/**
 * Destination surface for an outgoing body. Task comments behave like a
 * project channel for item visibility, but disallow `@all` because they are
 * not delivered to a channel audience.
 */
export type MentionSurface =
  'project_channel' | 'workspace_channel' | 'side_channel' | 'dm' | 'task_comment';

/**
 * What the caller knows about one target. The server computes these facts from
 * D1; the client uses the same table to filter autocomplete suggestions.
 */
export interface MentionTargetFacts {
  /** `user`: target exists and is active. */
  active?: boolean;
  /** `user`: target belongs to the destination (channel or project). */
  member?: boolean;
  /**
   * Items: the author can read it AND every member of the destination can
   * read it. Item visibility rules are computed by the caller; this flag is
   * the result of applying `REALTIME_CHAT.md` §6.
   */
  readableByEveryMember?: boolean;
}

export interface MentionValidationContext {
  surface: MentionSurface;
  /** Number of members in the destination (including the author). */
  memberCount: number;
  /** Facts keyed by `mentionKey(type, id)`; missing targets are invalid. */
  targets?: Readonly<Record<string, MentionTargetFacts>>;
}

/** `@all` is allowed in group channels with at least two members, never in DMs or comments. */
export function allowsAllMentions(surface: MentionSurface, memberCount: number): boolean {
  return surface !== 'dm' && surface !== 'task_comment' && memberCount >= 2;
}

function itemRule(token: MentionToken, context: MentionValidationContext): boolean {
  const facts = context.targets?.[mentionKey(token.type, token.id)];
  return facts?.readableByEveryMember === true;
}

/**
 * The validation rules table from `docs/REALTIME_CHAT.md` §6. Keep all
 * type-specific rules here so server validation and client autocomplete cannot
 * drift.
 */
export const MENTION_RULES: Record<
  MentionType,
  (token: MentionToken, context: MentionValidationContext) => boolean
> = {
  user: (token, context) => {
    const facts = context.targets?.[mentionKey(token.type, token.id)];
    return facts?.active === true && facts.member === true;
  },
  all: (_token, context) => allowsAllMentions(context.surface, context.memberCount),
  task: itemRule,
  milestone: itemRule,
  document: itemRule,
  note: itemRule,
};

/** Whether one parsed token passes the shared rules table. */
export function isMentionAllowed(token: MentionToken, context: MentionValidationContext): boolean {
  return MENTION_RULES[token.type](token, context);
}

/** Returns the parsed tokens the shared rules table rejects. */
export function invalidMentionTokens(
  tokens: readonly MentionToken[],
  context: MentionValidationContext,
): MentionToken[] {
  return tokens.filter((token) => !isMentionAllowed(token, context));
}

/** Canonical token strings for `422 validation_failed` details. */
export function mentionTokenStrings(tokens: readonly MentionToken[]): string[] {
  return tokens.map((token) => buildMentionToken(token.type, token.id));
}

// ---------------------------------------------------------------------------
// API DTOs (POST /mentions/resolve, GET /mentions/search)
// ---------------------------------------------------------------------------

export const MentionTypeSchema = z.enum(MENTION_TYPES);

export const MentionResolveItem = z.object({
  type: MentionTypeSchema,
  id: z.string().min(1).max(64),
});
export type MentionResolveItem = z.infer<typeof MentionResolveItem>;

export const MentionResolveInput = z.object({
  items: z.array(MentionResolveItem).max(100),
});
export type MentionResolveInput = z.infer<typeof MentionResolveInput>;

/**
 * One resolved token. Unreadable items return `accessible: false` with no
 * label or URL (`AUTH_AND_PERMISSIONS.md` §9).
 */
export const MentionResolvedDto = z.object({
  type: MentionTypeSchema,
  id: z.string().min(1),
  label: z.string().optional(),
  url: z.string().optional(),
  accessible: z.boolean(),
});
export type MentionResolvedDto = z.infer<typeof MentionResolvedDto>;

export const MentionResolveResponse = z.array(MentionResolvedDto);
export type MentionResolveResponse = z.infer<typeof MentionResolveResponse>;

/** Item types accepted by autocomplete; `@all` is added client-side. */
export const MENTION_SEARCH_TYPES = ['user', ...MENTION_ITEM_TYPES] as const;
export type MentionSearchType = (typeof MENTION_SEARCH_TYPES)[number];

export const MentionCandidateDto = z.object({
  type: MentionTypeSchema,
  id: z.string().min(1),
  label: z.string(),
  url: z.string().optional(),
});
export type MentionCandidateDto = z.infer<typeof MentionCandidateDto>;

/** Users first, then item candidates ordered by type. */
export const MentionSearchResponse = z.object({
  users: z.array(MentionCandidateDto),
  items: z.array(MentionCandidateDto),
});
export type MentionSearchResponse = z.infer<typeof MentionSearchResponse>;

export const MentionSearchQuery = z.object({
  q: z.string().trim().max(100).default(''),
  channelId: Ulid,
  /** Item/user types to include; all types when omitted. */
  types: z.array(z.enum(MENTION_SEARCH_TYPES)).optional(),
});
export type MentionSearchQuery = z.infer<typeof MentionSearchQuery>;
