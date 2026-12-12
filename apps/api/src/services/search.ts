import {
  SEARCH_HIGHLIGHT_CLOSE as CLOSE,
  SEARCH_HIGHLIGHT_OPEN as OPEN,
  SEARCH_TYPES,
  type SearchGroupDto,
  type SearchHitDto,
  type SearchQuery,
  type SearchResponse,
  type SearchType,
} from '@collab/shared';
import { eq, inArray, sql, type SQL } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import { channels, projects } from '../db/schema';
import type { Env } from '../env';
import { isAdmin, projectAccessSql, scopedReadSql, type Actor } from '../policy';
import { searchMessages } from './messages';

/** Longest project-description snippet returned for a `LIKE` match. */
const PROJECT_SNIPPET_CHARS = 200;

/** FTS5 `snippet()` context is measured in tokens, not characters. */
const SNIPPET_TOKENS = 12;

interface SearchRow {
  id: string;
  title: string;
  snippet: string;
  projectId: string | null;
  projectName: string | null;
  folderId: string | null;
  updatedAt: number;
}

interface ProjectSearchRow {
  id: string;
  name: string;
  description: string;
  updatedAt: number;
}

const FTS_TERM = /[\p{L}\p{N}_]+/gu;

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

/**
 * Splits user input into FTS5 terms. Operators (`"`, `*`, `:`, `-`, `NEAR`,
 * `AND`, …) are never passed through: only letters, digits and underscores
 * survive, and every term is quoted.
 */
export function extractTerms(raw: string): string[] {
  return raw.normalize('NFKC').match(FTS_TERM) ?? [];
}

/**
 * Builds a safe FTS5 `MATCH` expression. Every term is quoted (so reserved
 * words stay literal) and the final term gets a prefix wildcard for as-you-type
 * search. Returns an empty string when the input has no terms, so callers skip
 * the `MATCH` entirely instead of sending an empty expression (a syntax error).
 */
export function buildFtsMatch(raw: string): string {
  const terms = extractTerms(raw);
  return terms
    .map((term, index) => {
      const quoted = `"${term.replaceAll('"', '""')}"`;
      return index === terms.length - 1 ? `${quoted}*` : quoted;
    })
    .join(' ');
}

function likePattern(raw: string): string {
  return `%${raw.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

/** Escapes text and wraps case-insensitive literal term matches in markers. */
function highlightPlainText(text: string, terms: string[]): string {
  const lower = text.toLowerCase();
  const ranges: Array<[number, number]> = [];
  for (const term of terms) {
    const needle = term.toLowerCase();
    let index = lower.indexOf(needle);
    while (index !== -1) {
      ranges.push([index, index + needle.length]);
      index = lower.indexOf(needle, index + needle.length);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);

  const merged: Array<[number, number]> = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }

  let result = '';
  let cursor = 0;
  for (const [start, end] of merged) {
    result += escapeHtml(text.slice(cursor, start));
    result += `${OPEN}${escapeHtml(text.slice(start, end))}${CLOSE}`;
    cursor = end;
  }
  return result + escapeHtml(text.slice(cursor));
}

/** `searchMessages` marks snippets with `<mark>`; normalize to safe markers. */
function snippetFromMessage(raw: string): string {
  return escapeHtml(raw.replaceAll('<mark>', OPEN).replaceAll('</mark>', CLOSE));
}

async function searchProjects(
  db: Database,
  actor: Actor,
  query: SearchQuery,
  terms: string[],
): Promise<SearchHitDto[]> {
  const conditions: SQL[] = [
    projectAccessSql(actor.id, isAdmin(actor), sql`projects.id`),
    sql`projects.name like ${likePattern(query.q)} escape '\\'`,
  ];
  if (query.projectId) conditions.push(sql`projects.id = ${query.projectId}`);

  const rows = await db.all<ProjectSearchRow>(sql`
    select projects.id as id, projects.name as name,
           projects.description as description, projects.updated_at as updatedAt
      from projects
     where ${sql.join(conditions, sql` and `)}
     order by projects.updated_at desc, projects.id desc
     limit ${query.limit}
  `);

  return rows.map((row) => {
    const description =
      row.description.length > PROJECT_SNIPPET_CHARS
        ? `${row.description.slice(0, PROJECT_SNIPPET_CHARS)}…`
        : row.description;
    return {
      type: 'projects',
      id: row.id,
      title: row.name,
      snippet: highlightPlainText(description, terms),
      projectId: row.id,
      projectName: row.name,
      folderId: null,
      channelId: null,
      channelName: null,
      updatedAt: row.updatedAt,
    };
  });
}

async function searchTasks(
  db: Database,
  actor: Actor,
  query: SearchQuery,
  match: string,
): Promise<SearchHitDto[]> {
  const conditions: SQL[] = [
    sql`tasks_fts match ${match}`,
    scopedReadSql(actor.id, isAdmin(actor), {
      projectId: sql`tasks.project_id`,
      visibility: sql`tasks.visibility`,
      createdBy: sql`tasks.created_by`,
      deletedAt: sql`tasks.deleted_at`,
    }),
  ];
  if (query.projectId) conditions.push(sql`tasks.project_id = ${query.projectId}`);

  const rows = await db.all<SearchRow>(sql`
    select tasks.id as id, tasks.title as title,
           tasks.project_id as projectId, projects.name as projectName,
           snippet(tasks_fts, -1, ${OPEN}, ${CLOSE}, '…', ${SNIPPET_TOKENS}) as snippet,
           tasks.updated_at as updatedAt
      from tasks_fts
      join tasks on tasks.rowid = tasks_fts.rowid
      left join projects on projects.id = tasks.project_id
     where ${sql.join(conditions, sql` and `)}
     order by tasks.updated_at desc, tasks.id desc
     limit ${query.limit}
  `);

  return rows.map((row) => ({
    type: 'tasks',
    id: row.id,
    title: row.title,
    snippet: escapeHtml(row.snippet),
    projectId: row.projectId,
    projectName: row.projectName,
    folderId: null,
    channelId: null,
    channelName: null,
    updatedAt: row.updatedAt,
  }));
}

async function searchNotes(
  db: Database,
  actor: Actor,
  query: SearchQuery,
  match: string,
): Promise<SearchHitDto[]> {
  const conditions: SQL[] = [
    sql`notes_fts match ${match}`,
    scopedReadSql(actor.id, isAdmin(actor), {
      projectId: sql`notes.project_id`,
      visibility: sql`notes.visibility`,
      createdBy: sql`notes.created_by`,
      deletedAt: sql`notes.deleted_at`,
    }),
  ];
  if (query.projectId) conditions.push(sql`notes.project_id = ${query.projectId}`);

  const rows = await db.all<SearchRow>(sql`
    select notes.id as id, notes.title as title,
           notes.project_id as projectId, projects.name as projectName,
           notes.folder_id as folderId,
           snippet(notes_fts, -1, ${OPEN}, ${CLOSE}, '…', ${SNIPPET_TOKENS}) as snippet,
           notes.updated_at as updatedAt
      from notes_fts
      join notes on notes.id = notes_fts.ref_id
      left join projects on projects.id = notes.project_id
     where ${sql.join(conditions, sql` and `)}
     order by notes.updated_at desc, notes.id desc
     limit ${query.limit}
  `);

  return rows.map((row) => ({
    type: 'notes',
    id: row.id,
    title: row.title,
    snippet: escapeHtml(row.snippet),
    projectId: row.projectId,
    projectName: row.projectName,
    folderId: row.folderId,
    channelId: null,
    channelName: null,
    updatedAt: row.updatedAt,
  }));
}

async function searchDocuments(
  db: Database,
  actor: Actor,
  query: SearchQuery,
  match: string,
): Promise<SearchHitDto[]> {
  const conditions: SQL[] = [
    sql`documents_fts match ${match}`,
    scopedReadSql(actor.id, isAdmin(actor), {
      projectId: sql`documents.project_id`,
      visibility: sql`documents.visibility`,
      createdBy: sql`documents.created_by`,
      deletedAt: sql`documents.deleted_at`,
    }),
    sql`files.deleted_at is null`,
  ];
  if (query.projectId) conditions.push(sql`documents.project_id = ${query.projectId}`);

  const rows = await db.all<SearchRow>(sql`
    select documents.id as id, documents.name as title,
           documents.project_id as projectId, projects.name as projectName,
           documents.folder_id as folderId,
           snippet(documents_fts, 1, ${OPEN}, ${CLOSE}, '…', ${SNIPPET_TOKENS}) as snippet,
           documents.updated_at as updatedAt
      from documents_fts
      join documents on documents.id = documents_fts.ref_id
      join files on files.id = documents.file_id
      left join projects on projects.id = documents.project_id
     where ${sql.join(conditions, sql` and `)}
     order by documents.updated_at desc, documents.id desc
     limit ${query.limit}
  `);

  return rows.map((row) => ({
    type: 'documents',
    id: row.id,
    title: row.title,
    snippet: escapeHtml(row.snippet),
    projectId: row.projectId,
    projectName: row.projectName,
    folderId: row.folderId,
    channelId: null,
    channelName: null,
    updatedAt: row.updatedAt,
  }));
}

async function searchMessageGroup(
  env: Env,
  db: Database,
  actor: Actor,
  query: SearchQuery,
): Promise<SearchHitDto[]> {
  const hits = await searchMessages(env, actor, query.q, query.limit, query.projectId);
  if (hits.length === 0) return [];

  const channelRows = await db
    .select({
      id: channels.id,
      name: channels.name,
      projectId: channels.projectId,
      projectName: projects.name,
    })
    .from(channels)
    .leftJoin(projects, eq(projects.id, channels.projectId))
    .where(inArray(channels.id, [...new Set(hits.map((hit) => hit.channelId))]));

  const byId = new Map(channelRows.map((row) => [row.id, row]));
  const items: SearchHitDto[] = [];
  for (const hit of hits) {
    const channel = byId.get(hit.channelId);
    if (!channel) continue;
    if (query.projectId && channel.projectId !== query.projectId) continue;
    items.push({
      type: 'messages',
      id: hit.id,
      title: channel.name ?? 'Direct message',
      snippet: snippetFromMessage(hit.snippet),
      projectId: channel.projectId,
      projectName: channel.projectName,
      folderId: null,
      channelId: channel.id,
      channelName: channel.name,
      updatedAt: hit.createdAt,
    });
  }
  return items;
}

/**
 * Global search across projects, tasks, notes, documents and messages.
 * Permission filtering comes from the canonical policy predicates (project
 * access for scoped items, channel membership for messages), never from a
 * post-hoc check: inaccessible rows are filtered inside each query.
 */
export async function search(env: Env, actor: Actor, query: SearchQuery): Promise<SearchResponse> {
  const db = createDb(env.DB);
  const terms = extractTerms(query.q);
  const match = buildFtsMatch(query.q);
  const requested: SearchType[] = query.types
    ? SEARCH_TYPES.filter((type) => query.types?.includes(type))
    : [...SEARCH_TYPES];

  const groups: SearchGroupDto[] = [];
  for (const type of requested) {
    let items: SearchHitDto[];
    switch (type) {
      case 'projects':
        items = await searchProjects(db, actor, query, terms);
        break;
      case 'tasks':
        items = match ? await searchTasks(db, actor, query, match) : [];
        break;
      case 'notes':
        items = match ? await searchNotes(db, actor, query, match) : [];
        break;
      case 'documents':
        items = match ? await searchDocuments(db, actor, query, match) : [];
        break;
      case 'messages':
        items = match ? await searchMessageGroup(env, db, actor, query) : [];
        break;
    }
    groups.push({ type, items });
  }

  return {
    q: query.q,
    groups,
    total: groups.reduce((sum, group) => sum + group.items.length, 0),
  };
}
