import { z } from 'zod';

/** Product name used in copy, logs and user agents. */
export const APP_NAME = 'collab';

/** Maximum accepted upload size in bytes (25 MB). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/**
 * Multipart envelope allowance on top of {@link MAX_UPLOAD_BYTES}: boundaries,
 * part headers and scalar fields. Only the file part itself is 25 MB.
 */
export const MAX_UPLOAD_OVERHEAD_BYTES = 1024 * 1024;

/** Largest accepted upload request body: the file cap plus multipart overhead. */
export const MAX_UPLOAD_ENVELOPE_BYTES = MAX_UPLOAD_BYTES + MAX_UPLOAD_OVERHEAD_BYTES;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Invite links expire after seven days. */
export const INVITE_TTL_MS = 7 * DAY_MS;

/** Sliding session lifetime: thirty days of inactivity. */
export const SESSION_TTL_MS = 30 * DAY_MS;

/** Hard cap on a session's total lifetime: 180 days. */
export const SESSION_ABSOLUTE_CAP_MS = 180 * DAY_MS;

/** Maximum length of a chat message body, in characters. */
export const MESSAGE_MAX_CHARS = 4000;

/** Maximum number of attachments (files plus shared documents) per message. */
export const MESSAGE_MAX_ATTACHMENTS = 10;

/** Global user role. */
export const Role = z.enum(['admin', 'member']);
export type Role = z.infer<typeof Role>;

/** Account state. Disabled users cannot sign in. */
export const UserStatus = z.enum(['active', 'disabled']);
export type UserStatus = z.infer<typeof UserStatus>;

/** Project lifecycle state. Archived projects are read-only. */
export const ProjectStatus = z.enum(['active', 'archived']);
export type ProjectStatus = z.infer<typeof ProjectStatus>;

/** Milestone lifecycle state. */
export const MilestoneStatus = z.enum(['open', 'completed']);
export type MilestoneStatus = z.infer<typeof MilestoneStatus>;

/** Task workflow state. */
export const TaskStatus = z.enum(['todo', 'in_progress', 'in_review', 'done']);
export type TaskStatus = z.infer<typeof TaskStatus>;

/** Task priority. */
export const Priority = z.enum(['urgent', 'high', 'medium', 'low']);
export type Priority = z.infer<typeof Priority>;

/** Content visibility. Private content is author-only, including from admins. */
export const Visibility = z.enum(['private', 'public']);
export type Visibility = z.infer<typeof Visibility>;

/** Channel kind. DM and side-chat names are derived, not user-editable. */
export const ChannelKind = z.enum(['project', 'workspace', 'dm', 'side']);
export type ChannelKind = z.infer<typeof ChannelKind>;

/** Content kind a side chat hangs off (`DATA_MODEL.md` §5). */
export const ChannelParentType = z.enum(['task', 'milestone', 'document']);
export type ChannelParentType = z.infer<typeof ChannelParentType>;

/** Content kind a folder tree organizes (`DATA_MODEL.md` §4). */
export const FolderKind = z.enum(['note', 'document']);
export type FolderKind = z.infer<typeof FolderKind>;

/** Maximum Markdown body size for a note, in UTF-8 bytes (500 KB). */
export const NOTE_BODY_MAX_BYTES = 500 * 1024;

/** At most one `note.updated` activity per author and note in this window. */
export const NOTE_UPDATE_ACTIVITY_THROTTLE_MS = 10 * 60 * 1000;

/** Maximum calendar range span (`API_SPEC.md` §12). */
export const CALENDAR_RANGE_MAX_DAYS = 62;

/** Maximum reminders configured per calendar event. */
export const CALENDAR_MAX_REMINDERS = 3;

/** Default reminder offsets in minutes when the creator does not choose any. */
export const CALENDAR_DEFAULT_REMINDER_OFFSETS = [15] as const;

/** Largest reminder offset allowed by the schema, in minutes (one week). */
export const CALENDAR_MAX_REMINDER_OFFSET_MINUTES = 10_080;

/**
 * Workspace default IANA timezone for new accounts and for rows that predate a
 * deliberate choice. The team is based in India, so UTC is the wrong default:
 * it silently shifted due dates, reminders and day boundaries by 5h30m.
 */
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
