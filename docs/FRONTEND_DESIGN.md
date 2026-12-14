# Frontend Design

> **Where the visual rules live.** `docs/UI_DESIGN_SYSTEM.md` is authoritative for tokens, components, spacing, banned patterns and touch-target sizes; `docs/UI_SCREENS.md` has the wireframes. This file keeps behaviour, routes, data flow and the accessibility practices that are not visual (see decisions D38–D40).

Covers PWA-01…PWA-04 and the UI side of every feature. API contracts are in `API_SPEC.md`. Protocol is in `REALTIME_CHAT.md`.

## 1. Stack

| Concern | Choice | Notes |
|---|---|---|
| Framework | Svelte 5 (runes) + SvelteKit | `adapter-static`, SPA mode |
| Rendering | Client only | Root layout: `export const ssr = false; export const prerender = false;` Static adapter `fallback: 'index.html'` |
| Styling | Tailwind CSS + CSS variables for design tokens | Tokens in §3 |
| Headless UI | `bits-ui` (accessible primitives: dialog, popover, menu, tabs, tooltip, select, combobox) | Lightweight, keyboard and ARIA handled. Wrap in `lib/components/ui/*` |
| Icons | Lucide icon set for Svelte | Import icons individually (tree-shaken) |
| Editor | Tiptap (core + starter extensions + table + task list) with a Markdown serializer | Lazy-loaded on note routes only |
| Drag and drop | `svelte-dnd-action` or an equivalent with keyboard support | Verify Svelte 5 compatibility and keyboard behavior before adopting. Fallback is a custom pointer-events implementation with the "Move to…" menu (§6.3) |
| API client | Hono RPC `hc<AppType>` + a small query cache in `lib/api` | No heavy state library |
| Realtime | Single WebSocket client in `lib/ws` | §8 |
| Dates | Native `Intl` + small helpers | Avoid large date libraries |
| Calendar UI | Custom month, week and agenda components | Avoid heavy calendar libraries |
| Markdown rendering (messages, comments) | A small Markdown renderer plus DOMPurify | Never use `{@html}` on unsanitized content |

Rules: add a dependency only with a stated reason and a bundle-size check. Initial route JS target is under 200 KB gzipped for the shell. Check with the build report and record numbers in the PR. Treat the target as a goal, not a gate, until `T071`.

## 2. Information architecture and routes

All routes are client-side under SvelteKit's `src/routes`.

```
/login                              public
/invite/[token]                     public (invite landing)
/(app)                              guarded layout (requires session)
  /                                 Home
  /projects                         Project list
  /projects/[id]                    Overview (tabs below)
  /projects/[id]/board              Kanban + list toggle
  /projects/[id]/tasks/[taskId]     Task detail (drawer route)
  /projects/[id]/milestones
  /projects/[id]/notes
  /projects/[id]/notes/[noteId]
  /projects/[id]/documents
  /projects/[id]/chat               Opens project's #general, channel switcher
  /projects/[id]/calendar
  /projects/[id]/activity
  /me                               Personal home
  /me/tasks     /me/tasks/[taskId]
  /me/todos
  /me/notes     /me/notes/[noteId]
  /me/documents
  /me/reminders
  /chat                             All channels
  /chat/[channelId]                 Query: ?around=<messageId>
  /calendar                         All my calendars, query ?event=<id>
  /notifications
  /search                           Query ?q=
  /settings/profile
  /settings/appearance
  /settings/chat
  /settings/devices
  /settings/notifications
  /admin/members                    Admin only (route guard + API enforced)
  /admin/invites                    Admin only
  /admin/projects                   Admin only
```

Guards: the `(app)` layout calls `GET /me`. A `401` redirects to `/login?next=<path>`. Admin routes redirect non-admins to `/`. The UI hides admin actions for non-admins, but the API is the enforcement.

## 3. Design tokens and theming

Dark is the default (PWA-02). Values, contrast pairs, accent presets and the banned-pattern list are in `docs/UI_DESIGN_SYSTEM.md` §2; `tokens.css` and `accents.css` are the only files that author colours.

An inline script in `app.html` sets `data-theme` and `data-accent` before first paint from `localStorage('theme')` and `localStorage('accent')` (defaults `dark`/`indigo`) to avoid a flash. Theme and accent are device-local; the picker is under Settings → Appearance, and the theme also appears in the user menu.

Rules:

- Components use semantic tokens only. No literal colours outside `tokens.css`/`accents.css`; `pnpm lint:ui` enforces this.
- Priority and status are never conveyed by color alone. Every priority has an icon and a text label.
- Visible focus ring (2 px, offset) on every interactive element, from `--focus-ring`.
- `prefers-reduced-motion` disables non-essential animation, including drag animations beyond position changes.
- Target sizes and the border policy follow `UI_DESIGN_SYSTEM.md` §9–§10 (32 px controls, 40 px on coarse pointers; `border-line` for dividers, `border-border` only for controls).
- Respect `prefers-color-scheme` only when the user selects System.

## 4. App shell and layout

Desktop (≥1024 px):

```
┌───────────┬─────────────────────────────────────────────┐
│ Left rail │ Top bar: search ⌕   🔔(badge)   avatar menu │
│  Home     ├─────────────────────────────────────────────┤
│  Chat     │                                             │
│  Projects │                 Main content                │
│  Personal │                                             │
│  Calendar │                                             │
│  Admin*   │                                             │
└───────────┴─────────────────────────────────────────────┘
```

- Tablet (640–1023 px): rail collapses to icons.
- Mobile (<640 px): bottom tab bar with Home, Chat, Projects, Calendar, More. Top bar keeps search and bell. Drawers become full-screen sheets.
- Chat is a two-pane layout on desktop (channel list + conversation) and a stack on mobile.
- Landmarks: `header`, `nav` (labeled), `main`, and a skip-to-content link as the first focusable element.
- Page titles update per route (`document.title`) and focus moves to the main heading on navigation.

## 5. Shared components (`lib/components/ui`)

Button, IconButton, Input, Textarea, Select, Checkbox, Switch, Tabs, Dialog (bottom sheet under `lg`), Sheet, Popover, DropdownMenu, Tooltip, Toast (live region), Avatar, Badge, Kbd, Separator, SectionHeader, ListRow, Spinner, ProgressBar (with text value), EmptyState, Skeleton, FolderTree (ARIA tree with keyboard navigation and a "Move to…" alternative to drag). Feature-level components (PriorityLabel, StatusLabel, RelativeTime, FileDropzone, mention chip) live beside their feature.

Conventions: components accept `class` and forward attributes. Every component has a short usage comment and a keyboard behavior note. Forms use the shared Zod schemas, show inline errors tied with `aria-describedby`, and move focus to the first invalid field on submit.

## 6. Feature screens

### 6.1 Home

Sections: My tasks due soon (assigned to me, due in the next 7 days or overdue), Today's events, Unread channels and mentions, Recent activity, Active projects with progress.

### 6.2 Projects

- List: cards with name, progress bar (milestones), member avatars, archived toggle. Admin sees "New project".
- Overview tab: progress, milestone list preview, member progress (per member: done/assigned bar), upcoming events, recent activity. Admin sees "Manage members" (add, remove).
- Sub-nav tabs: Overview, Board, Milestones, Notes, Documents, Chat, Calendar, Activity.

### 6.3 Kanban board and list (TSK-02)

- Columns: To do, In progress, In review, Done. Card: title, priority label (icon + text), assignee avatar, due date (overdue styled with text, not only color), milestone chip, todos count, private lock icon for private tasks.
- Filters bar: assignee (including "me" and "unassigned"), priority, milestone, search, "show private only". Filters are reflected in the URL.
- Drag and drop between and within columns. Optimistic move with rollback on error via `POST /tasks/:id/move`.
- **Keyboard and assistive alternative (required):** every card has a "Move to…" menu (status and position: top/bottom). Additionally, with the card focused: `Space` picks up, arrow keys move, `Space` drops, `Esc` cancels, with live-region announcements ("Moved to In review, position 2 of 5"). If the chosen DnD library cannot do this, the menu alone is the minimum and the board must still be fully operable.
- "Done" column shows the most recent 50 with "Load more".
- Quick add at the bottom of each column. Full create dialog has all fields.
- List view: sortable table with the same filters, bulk status change optional (SHOULD).

### 6.4 Task detail (drawer / page)

Header: title (inline edit), status, priority, assignee, due date, milestone, visibility badge, "Make public" (author, private only). Body: Markdown description editor (reuse note editor in a simple configuration). Tabs: Todos (my checklist for this task, visible only to me), Comments, Chat (side chat), Activity. Conflict handling: on `409 version_conflict`, show a banner with "Reload" and "Overwrite".

### 6.5 Milestones

List with title, due date, progress bar (percent and "x of y tasks" text), status toggle (open/completed). Create and edit dialog. Reorder by drag with keyboard alternative. Clicking a milestone filters the board.

### 6.6 Personal workspace (`/me/*`)

My tasks (all assigned to me across projects plus personal tasks, grouped by project), My todos (standalone list with add, check, reorder, due date), personal notes, personal documents, reminders list. A visible lock indicator reminds that personal items are private.

### 6.7 Notes (NOTE-01…06)

- Layout: a folder tree beside the note list. Tree roots are "All notes" plus the top-level folders; folders nest. The list shows the selected folder's notes (title, updated time, visibility badge), sorted by last edited. Search spans the whole scope, not just the selected folder.
- Folder actions: create, rename, move and delete from a menu. Drag and drop onto folders is supported, with a "Move to…" menu as the keyboard alternative. Deleting a non-empty folder explains that it must be emptied first.
- Route state: `/projects/[id]/notes?folder=<id>` and `/me/notes?folder=<id>`; opening a note keeps the folder context for Back.
- Editor: Tiptap with a toolbar (headings, bold, italic, strike, code, link, lists, checklist, quote, code block, table, hr) and keyboard shortcuts. Markdown is the stored format. A "Markdown" toggle shows and edits the source.
- Autosave: debounce 1.5 s, "Saving… / Saved" status in a live region, sends `version`. On `409`, show the conflict banner: "Someone else edited this" with **Reload their version** (keeps local copy in a dialog for copy) or **Overwrite**.
- Visibility badge and "Make public" for private notes. Read-only state when the project is archived.
- Sanitize link targets. No raw HTML in notes. No images in the MVP.
- Markdown serializer limits (T031): underline has no Markdown syntax; table cells must be inline-only to round-trip (merged or multi-block cells fall back to HTML and are sanitized away); loose list spacing is normalized; ordered lists restart at 1. Raw HTML and image syntax are not rendered.

### 6.8 Documents (DOC-01…06)

- Folder tree beside the document list, same interaction model as notes. Uploads go into the selected folder; files can be moved with a "Move to…" menu or drag and drop with a keyboard alternative.
- Grid or list with name, type icon, size, uploader, date, visibility. Drag-and-drop dropzone and a button. Upload progress with cancel. Validation errors for size and type shown inline.
- Preview dialog for images and PDFs. Others show a download button.
- Rename inline, move, delete with confirm, "Make public" for private ones.

### 6.9 Chat (CHAT-01…08)

- Left pane groups: Direct messages, Workspace channels, Projects (collapsible, each with its channels), Side chats (nested under their parent label). Each item shows unread badge and mention badge. A "Browse channels" dialog joins workspace channels. "New DM" opens a member picker.
- Conversation: header (name, topic, members button, search, mute), message list, composer.
- Message list: ascending, grouped by author and time, day separators, an "unread" divider, auto-scroll when at the bottom, a "Jump to latest" button otherwise. Load older pages on scroll up using `before`. Keep the DOM bounded by trimming far-off pages (optional). Edited marker, deleted placeholder, failed/pending state with retry.
- Message actions (hover, focus and long-press): react, edit, delete, copy link, reply is not applicable (no threads).
- Reactions: curated set of about 24 emoji plus a text input for any emoji. No heavy picker library.
- Attachments: images show thumbnails, others show file chips. Drag and drop onto the composer. Max 10, 25 MB each.
- Composer: multi-line (`Enter` send, `Shift+Enter` newline, configurable), `@` opens the mention popover, `/` at the start opens the command palette with usage help, paste and drop files, attach button. Mention and command popovers are comboboxes with proper ARIA (`aria-activedescendant`, live result count).
- Polls: card with options, vote bars (percent and count as text), "Close poll", voters listed on expand.
- Presence dots on avatars (with text alternative). Typing indicator line ("Maria is typing…"). "Seen by" avatars.
- Side chats: opened from a task, milestone or document ("Chat" button). Archive and delete from the header menu.
- Search box scoped to the channel and a global search link.

### 6.10 Calendar (CAL-01…05)

- Views: Month, Week (time grid), Agenda (list). Toggle between "All" and a specific project. Today button, prev/next.
- Items: calendar events (solid), milestone due dates and my task due dates (outlined, read-only, differentiated by icon and label as well as style).
- Create or edit event dialog: title, project or personal, date and time pickers with timezone shown, all-day, location, meeting link (validated URL), attendees (project members), reminder offsets (default 15 min, up to 3), description.
- Event details popover: attendees with responses, "Join" link button for meeting URL, accept/decline for attendees, edit and cancel for creator and admin.
- Keyboard: arrow keys move focus across days, `Enter` opens the day or event. Agenda view is the accessible fallback for screen readers.

### 6.11 Notifications

- Bell with unread count. Dropdown shows the latest 10, "Mark all read", link to `/notifications`. The full page has filters (All, Unread) and per-item mark read, acknowledge for reminders.
- Settings page: toggle matrix per type (in-app, push, email where applicable), per-project mute list, a "Enable push on this device" control with state (unsupported, needs install on iOS, denied, enabled), and a "Send test notification" button (sends a push to the current user only).

### 6.12 Search

Global search field in the top bar (`/` focuses it). Results grouped by type with snippets, keyboard navigable. Filters by type and project.

### 6.13 Settings and admin

- Profile: name, timezone.
- Appearance: theme tiles (Dark, Light, System) and accent presets, both saved on this device.
- Devices: sessions list with revoke, "sign out everywhere else".
- Admin Members: table with role, status, last login, actions (promote, demote, disable, enable) with confirmation and last-admin guard messaging.
- Admin Invites: invite form (email), list with status, resend, revoke, last send status from `email_log`.
- Admin Projects: list, create, archive, manage members.

## 7. Empty, loading, error states

- Every list has a skeleton while loading, an `EmptyState` with a primary action, and an error state with retry.
- Network errors show a toast and keep user input. Optimistic changes roll back with a message.
- A global offline banner appears when `navigator.onLine` is false or the WebSocket has been disconnected for more than 10 s, with "Reconnecting…".
- `401` anywhere redirects to login preserving `next`. `404` pages say "not found or you don't have access" without hinting which.

## 8. Client data and realtime

- `lib/api`: typed client, error normalization into the shared error shape, request de-duplication, and a tiny cache keyed by endpoint + params with explicit invalidation helpers. Mutations return updated entities which patch the cache.
- `lib/ws`: one singleton. Responsibilities: connect after auth, heartbeat, reconnect with backoff and jitter, Zod-validate inbound frames, expose a typed event emitter, queue outbound `message.send` frames while connecting (bounded), and trigger REST backfill after reconnect (`REALTIME_CHAT.md` §4).
- Stores (Svelte 5 runes in `.svelte.ts` modules): `session`, `channels`, `messages` (per channel), `presence`, `typing`, `notifications`, `theme`. Stores subscribe to WS events and API mutations.
- Optimistic UI: messages render immediately with `pending` state keyed by `clientMsgId` and reconcile when `message.created` or the ack arrives. Failures show "Failed to send. Retry" and keep the draft.
- Idle detection: no input for 60 s sends `presence.set idle`. Focus and input send `active`.

## 9. PWA (PWA-01)

- `static/manifest.webmanifest`: `name`, `short_name`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `background_color` and `theme_color` matching the dark theme, icons 192, 512 and a maskable 512, plus shortcuts (New task, Chat).
- Service worker (`src/service-worker.ts`, SvelteKit's service worker support):
  - Precache the app shell (build and static files).
  - Navigation requests fall back to the cached `index.html` when offline.
  - **Never cache API responses or file downloads.** Privacy and permission correctness come first.
  - Push and notification click handlers per `NOTIFICATIONS_AND_EVENTS.md` §5.2.
  - Update flow: when a new service worker is waiting, show a toast "New version available" with a Reload action. Do not auto-reload mid-typing.
- Install UX: capture `beforeinstallprompt` and offer an "Install app" button in the user menu (Android/desktop Chrome). On iOS show a one-time hint explaining Share → Add to Home Screen, because push requires it.
- Offline behavior in the MVP: app shell opens, an offline banner shows, data requests fail gracefully. No offline editing.
- App badge via the Badging API where available.

## 10. Accessibility (PWA-03)

Target WCAG 2.2 AA. Required practices:

- Semantic HTML first. ARIA only where native elements cannot express the pattern.
- All functionality keyboard operable, no keyboard traps, logical tab order, visible focus.
- Dialogs and sheets trap focus, restore focus on close, close on `Esc`.
- Live regions for toasts, saving status, new chat messages (polite), typing is **not** announced.
- Form controls have labels, errors are associated and announced.
- Drag and drop always has a non-drag alternative (§6.3). Folder trees are `role="tree"` with arrow-key navigation, and moving folders or files has a menu alternative.
- Do not rely on color alone. Respect reduced motion and forced colors (accent hue is ignored in forced colors).
- Chat: new messages in the focused channel are announced politely, with a setting to turn that off. The message list is a `role="log"`.
- Test with axe in Playwright in **both themes** (`A11Y_THEME=dark|light`) and a manual keyboard and screen reader pass (`T071`).

## 11. Testing hooks

- Prefer role- and label-based selectors in tests. Add `data-testid` only where no accessible hook exists.
- Provide a `?test=1`-free build: no test-only code paths in production. Use API fixtures and a stubbed OAuth provider (see `TESTING_AND_CI.md`).

## 12. Folder structure

```
apps/web/src/
  app.html  app.css  service-worker.ts
  routes/ ...                       # per §2, thin: load + compose features
  lib/
    api/        client.ts  cache.ts  errors.ts
    ws/         client.ts  events.ts
    stores/     session.svelte.ts  channels.svelte.ts  messages.svelte.ts  ...
    components/ui/                  # shared primitives
    features/   auth/ projects/ tasks/ notes/ documents/ chat/ calendar/ notifications/ search/ admin/
    styles/     tokens.css  accents.css
    utils/      dates.ts  format.ts  a11y.ts
```
