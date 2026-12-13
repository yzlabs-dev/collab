# Auth and Permissions

Covers: AUTH-01…AUTH-10, ROL-01…ROL-04, and every access rule used elsewhere in the spec.

## 1. Principles

1. Invite-only. No self sign-up, no password, no OTP.
2. Server-side sessions with opaque tokens. No JWT for sessions.
3. Every read and write of user content goes through `apps/api/src/policy/`. Routes and services never write ad-hoc access checks.
4. Inaccessible resources return `404 not_found`, never `403`, so existence does not leak. `403 forbidden` is used only when the resource is visible to the actor but the action is not allowed (e.g. a member calling an admin-only endpoint on a project they can see).
5. Private means author-only, including from admins.

## 2. User states

| State | Meaning |
|---|---|
| (no row) | Not a user. Can only hold an invite |
| `active` | Can sign in and use the app |
| `disabled` | Cannot sign in. Existing sessions and sockets are revoked. Data kept. Admin can re-enable |

Admin status is the `role` column. At least one active admin must always exist (ROL-02).

## 3. Invite flow

### 3.1 Sequence

```mermaid
sequenceDiagram
  actor A as Admin
  participant S as collab API
  participant E as Email provider
  actor M as Invitee
  participant G as Google

  A->>S: POST /admin/invites {email}
  S->>S: create invite (token hash, 7d expiry)
  S->>E: email with link APP_ORIGIN/invite/<token>
  E-->>M: invite email
  M->>S: open /invite/<token> (SPA)
  S-->>M: GET /auth/invites/<token> → {valid, maskedEmail, invitedByName}
  M->>S: GET /auth/google/start?invite=<token>
  S-->>M: set signed state cookie, 302 to Google (login_hint = invite email)
  M->>G: sign in
  G-->>S: GET /auth/google/callback?code&state
  S->>G: exchange code (PKCE), verify ID token
  S->>S: invite valid? Google email == invite email? create user, identity, join #general, mark invite accepted
  S-->>M: set session cookie, 302 /
```

### 3.2 Invite rules

- Created by admins only. The request body is `{ email }`. Invites carry no role and no project (D7). Everyone joins as `member`.
- The email is normalized (trim, lowercase). Reject with `409 conflict` if a user with that email already exists. If an open invite for that email exists, return `409 conflict` with a hint to use resend.
- Token: 32 random bytes from `crypto.getRandomValues`, base64url. Only `SHA-256(token)` is stored. The raw token appears only in the email link.
- Expiry: 7 days from creation or last resend.
- Single use: accepting sets `accepted_at` and `accepted_user_id` inside one `db.batch()` together with user creation.
- Resend: generates a new token, updates `token_hash`, `expires_at`, `last_sent_at`, increments `send_count`. The old link stops working. Cap resends at 5 per invite per day.
- Revoke: sets `revoked_at`. The link stops working.
- The public validation endpoint (`GET /auth/invites/:token`) returns the same generic `invite_invalid` for unknown, expired, revoked and accepted tokens. It returns a masked email only for valid tokens.
- Invite emails are always sent, regardless of notification preferences (the recipient has no account yet).

### 3.3 Email mismatch

If Google returns a verified email different from the invite email: do not create a user, do not consume the invite, return the user to `/invite/<token>` with `error=email_mismatch` and tell them which address to use (the masked invite email). Log the attempt without the Google email.

## 4. Google OAuth

Use the authorization-code flow with PKCE and a nonce. Scopes: `openid email profile`.

### 4.1 Start: `GET /api/v1/auth/google/start`

Query: optional `invite=<rawToken>`.

1. Generate `state`, `nonce`, `code_verifier` (random). Compute `code_challenge` (S256).
2. Set a signed cookie `__Host-oauth` (HMAC with `COOKIE_SIGNING_SECRET`, HttpOnly, Secure, SameSite=Lax, Path=/, 10 min) containing `{ state, nonce, verifier, inviteTokenHash? }`.
3. Redirect to Google. When an invite is present and valid, pass `login_hint=<invite email>`.

### 4.2 Callback: `GET /api/v1/auth/google/callback`

1. Read and verify the signed cookie. Compare `state` (constant-time). Clear the cookie.
2. Exchange `code` with the `code_verifier`.
3. Validate the ID token: signature against Google's JWKS (cache keys), `iss`, `aud` = `GOOGLE_CLIENT_ID`, `exp`, `nonce`, and `email_verified = true`. Reject otherwise.
4. Branch:

| Condition | Action |
|---|---|
| Cookie has an invite hash | Load the open invite. If invalid → `/login?error=invite_invalid`. If email mismatch → mismatch flow. Else create user + identity, auto-join `#general`, accept invite, create session |
| No invite, identity with this `sub` exists | Load the user. If `active` → create session. If `disabled` → `/login?error=no_access` |
| No invite, no identity, `users.email` matches an `active` user | Link a new identity (`provider_subject` = `sub`), update `name` and `avatar_url` if empty, create session. This path serves the bootstrap admin and any user who has no identity yet |
| Otherwise | `/login?error=no_access` (generic, no hint whether the email exists) |

5. On success: set the session cookie, update `last_login_at`, redirect to `/` (or a validated same-origin `next` path stored in the signed cookie).

### 4.3 Notes

- A user's identity is the Google `sub`. If their Google email changes later, the user row's email does not change automatically. An admin handles it. Not in MVP.
- Never trust `email` unless `email_verified` is true.
- For tests, the Google endpoints and JWKS URL are configurable via `GOOGLE_OAUTH_BASE_URL` / `GOOGLE_JWKS_URL`. These overrides are honored **only** when `ENVIRONMENT` is `test` or `development`. In production the values are hard-coded and the override variables are ignored.

## 5. Sessions

| Property | Value |
|---|---|
| Cookie name | `__Host-session` (requires `Secure`, `Path=/`, no `Domain`) |
| Attributes | `HttpOnly; Secure; SameSite=Lax; Path=/` |
| Token | 32 random bytes, base64url. Stored as SHA-256 hex in `sessions.token_hash` |
| Lifetime | 30 days, sliding. Update `last_used_at` and `expires_at` at most once per hour per session |
| Max age cap | Absolute cap of 180 days from `created_at` |
| Revocation | `revoked_at` set. Takes effect on the next request |
| Local development | Over `http://localhost` the `__Host-` prefix and `Secure` are not usable in some browsers. Use `ENVIRONMENT=development` to fall back to `session` with `Secure` off. Never in production |

Session middleware (`middleware/auth.ts`) loads the session and user in one query, rejects revoked, expired, or disabled-user sessions with `401 unauthorized`, and puts `{ user, session }` on the Hono context.

Session endpoints let a user list their sessions (device, country, last used, "this device" flag), revoke one, or revoke all others.

### CSRF

- Cookies are SameSite=Lax. Additionally, every non-GET/HEAD/OPTIONS request must carry `X-Requested-With: collab` **and** a same-origin `Origin` header (or, if absent, a same-origin `Referer`). Otherwise `403 forbidden`.
- The OAuth callback and invite validation are GET and exempt, but the callback is protected by the signed `state` cookie.
- The WebSocket upgrade checks `Origin` equals `APP_ORIGIN`.

## 6. Authorization model

### 6.1 Actor and context

```ts
type Actor = { id: string; role: 'admin' | 'member' };
```

The policy module exposes pure functions (unit-testable) plus SQL builders:

```ts
// policy/project.ts
canAccessProject(actor, isMember: boolean): boolean            // admin || member
// policy/scoped.ts  (notes, tasks, documents, calendar events)
canRead(actor, item: ScopedItem, isProjectMember: boolean): boolean
canEdit(actor, item, isProjectMember): boolean
canDelete(actor, item, isProjectMember): boolean
// policy/chat.ts
canReadChannel(actor, isChannelMember): boolean
canPostInChannel(actor, channel, isChannelMember): boolean
canModerateMessage(actor, message, channel): boolean
// policy/sql.ts
projectAccessSql(), scopedReadSql(alias), channelReadSql()
```

`ScopedItem = { projectId: string | null; visibility: 'private'|'public'; createdBy: string; deletedAt: number|null }`.

### 6.2 Rules

1. **Project access:** `admin` OR row in `project_members`.
2. **Scoped read:** the item is not deleted AND
   - personal (`project_id` NULL): actor is the author; or
   - project item: actor has project access AND (item is `public` OR actor is the author).
3. **Scoped edit:** actor can read the item AND
   - private or personal: actor is the author;
   - public task, milestone, note: any project member (admins count as project members here because they have project access);
   - public document: the uploader, or an admin (rename only);
   - calendar event: creator or admin.
4. **Scoped delete:** private or personal: author. Public: author or admin. (Public documents: ASSUMPTION O17.)
5. **Visibility change:** only the author; only private → public (ASSUMPTION O10). Making a task public requires its assignee (if any) to be a project member, which is always true for private tasks because the assignee is null or the author.
6. **Archived projects:** read-only for everyone except admin actions to unarchive. Writes to items, channels and events inside an archived project return `409 conflict` with code `project_archived`.
7. **Todos:** only the owner can read or write. A todo can reference a task only if the owner can read the task at attach time.
8. **Private tasks:** assignee must be null or the author. Excluded from milestone and member progress.
9. **Admin-only actions:** create, edit, archive and unarchive projects; add and remove project members; invite, resend, revoke; promote, demote, disable, enable users.
10. **Last-admin guard:** demoting or disabling the last active admin returns `409 conflict` with code `last_admin`.
11. **Folders:** personal folders are readable and writable only by their creator. Project folders are readable by anyone with project access; any project member can create, rename and move them; only the creator or an admin can delete one, and only when it is empty (`409 folder_not_empty`). A folder's kind and scope must match its items, and it cannot be moved into its own descendant (`422`). Folder access never widens item visibility.

### 6.3 Admin access to project channels

Admins can read every project. When an admin opens a project they did not belong to, the service adds them to that project's channels via `channel_members` (lazy, on first access), so chat stays membership-driven. They are not added to DMs or personal items.

## 7. Permission matrix

`PM` = project member. `Admin*` = admin acting on a project they can access (membership not required). `Author` = the creator.

| Resource / action | Admin | Member (PM) | Member (not PM) |
|---|---|---|---|
| List projects | all | assigned only | assigned only |
| Create, edit, archive project | ✔ | ✘ | ✘ |
| Add/remove project member | ✔ | ✘ | ✘ |
| Invite, resend, revoke | ✔ | ✘ | ✘ |
| Promote, demote, disable users | ✔ | ✘ | ✘ |
| View user directory (id, name, avatar) | ✔ | ✔ | ✔ |
| Create milestone | ✔* | ✔ | ✘ |
| Edit, reorder milestone | ✔* | ✔ | ✘ |
| Delete milestone | ✔* | Author | ✘ |
| Create task (public) | ✔* | ✔ | ✘ |
| Create task (private, in project) | ✔* | ✔ (Author only sees) | ✘ |
| Edit public task | ✔* | ✔ | ✘ |
| Delete public task | ✔* | Author | ✘ |
| Read/edit/delete private task | Author only | Author only | Author only |
| Comment on public task | ✔* | ✔ | ✘ |
| Edit/delete own comment | Author | Author | ✘ |
| Delete others' comment | ✔* | ✘ | ✘ |
| Personal tasks, todos, notes, documents, events | Owner only | Owner only | Owner only |
| Read public note/document/event | ✔* | ✔ | ✘ |
| Edit public note | ✔* | ✔ | ✘ |
| Delete public note | ✔* | Author | ✘ |
| Read note/document folder tree | ✔* | ✔ | Personal folders (owner) |
| Create/rename/move folder | ✔* | ✔ | Personal folders (owner) |
| Delete empty folder | ✔* | Creator | Personal folders (owner) |
| Create calendar event in project | ✔* | ✔ | ✘ |
| Edit/cancel public event | ✔* | Creator | ✘ |
| Respond to event | Attendee | Attendee | ✘ |
| Create project channel | ✔* | ✔ | ✘ |
| Create workspace channel | ✔ | ✔ | ✔ |
| Join/leave workspace channel | ✔ | ✔ | ✔ |
| Rename/archive/delete channel | ✔ (non-DM) | Creator | Creator |
| Post in channel | members of the channel | members | members |
| Edit own message | Author | Author | Author |
| Delete message | Author, or admin (non-DM, ASSUMPTION O15) | Author | Author |
| Read DM | Participants only (admins excluded) | Participants only | Participants only |
| Create side chat | on items they can read | on items they can read | personal items only |
| Delete side chat | Creator or admin (non-DM) | Creator | Creator |

## 8. File access

A file download or preview is allowed when **any** of these holds:

1. A non-deleted `documents` row references the file and the actor can read that document (§6.2 rule 2).
2. A non-deleted `message_attachments` row references the file, the message is not deleted, and the actor is in `channel_members` of that message's channel.

Everything else returns `404`. Uploaded-but-unattached files (created by `POST /files`) are readable only by the uploader until attached.

DM sharing of a private document (ASSUMPTION O5): the service creates a `message_attachments` row pointing at the same file with `document_id` set. Rule 2 grants DM participants read access to that file. The document itself stays private and its visibility is unchanged. Deleting the document does not delete the file while an attachment references it. Deleting the message removes the grant.

Serving rules:

- Stream from R2 through the Worker. No presigned or public URLs.
- Headers: `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `Cache-Control: private, no-store`.
- `Content-Disposition: attachment` for everything except preview-safe types (PNG, JPEG, GIF, WebP, PDF), which may be `inline` only on the `/preview` endpoint.
- Upload validation: size ≤ 25 MB (enforce from `Content-Length` and while streaming), extension and sniffed type checked against a denylist (executables, scripts, HTML, SVG, JS). The stored `mime_type` is the server-detected type, not the client-declared one.

## 9. Mention and reference permissions

- A mention token is accepted at send time only if the sender can read the target **and** the target is readable by every member of the destination (see `REALTIME_CHAT.md` §6). Otherwise `422 validation_failed`.
- When rendering, the client resolves tokens through `POST /mentions/resolve`, which applies the **viewer's** permissions and returns `accessible: false` with no label for items the viewer cannot read.

## 10. Rate limits and headers

Rate limits (per user, or per IP when unauthenticated). Implemented with KV counters: KV allows one write per second per key, so several requests fired in parallel (a page load) may not all be counted. The limiter therefore fails open when the store rejects a write; volumetric abuse is left to Cloudflare's edge. A Workers rate limiting binding is the durable fix if exact per-user counting matters.

| Endpoint group | Limit |
|---|---|
| `GET /auth/google/start`, `GET /auth/invites/:token` | 20 per minute per IP |
| `GET /auth/google/callback` | 20 per minute per IP |
| `POST /admin/invites`, resend | 20 per hour per admin |
| Message send (REST and WS) | 10 per 10 seconds per user |
| `POST /files`, `POST /documents` | 30 per hour per user |
| Everything else | 300 per minute per user |

Exceeding a limit returns `429 rate_limited` with `Retry-After`.

Security headers on all responses (HTML and API):

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: https://lh3.googleusercontent.com; connect-src 'self' wss://<APP_HOST>;
  font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
Strict-Transport-Security: max-age=63072000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

SvelteKit's static output may need a hash-based or nonce-less CSP adjustment for its inline bootstrap script. Resolve this in `T018` and keep the CSP as strict as the build allows. Google avatars are the only external image host.

## 11. Disable, demote, remove flows

| Action | Effects |
|---|---|
| Disable user | `status = 'disabled'`. Revoke all sessions. Call `UserDO.disconnectAll()`. Disable their push subscriptions. Keep memberships and content |
| Enable user | `status = 'active'`. Next Google sign-in works. Memberships intact |
| Remove from project | Delete `project_members` row and their `channel_members` rows for that project's channels and project-parented side chats, in one batch. Close nothing else. Tell `ChannelDO`s to invalidate membership. Their DMs and personal items are unaffected |
| Demote admin | `role = 'member'`. Next request uses the new role (role is read from the DB each request, never cached in the session) |

## 12. Audit trail

Admin actions (`invite.created|resent|revoked|accepted`, `user.role_changed`, `user.disabled|enabled`, `project.member_added|removed`, `project.created|archived`) are written as `activity_events` with `audience = 'admins'` (or `project`). This is the audit trail. There is no separate audit table in the MVP.
