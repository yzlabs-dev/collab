# U04 — Chat layout and navigation (Discord style)

**Depends on:** U03 · **Docs:** `docs/UI_SCREENS.md` S2 (layout, sidebar, header, mobile), `docs/UI_DESIGN_SYSTEM.md` §6, §8, §9

## Goal
Chat fills the screen like Discord: a channel sidebar next to a full-height message pane on desktop, and a list screen then a conversation screen on mobile.

## Scope
- Opt `chat` routes into the shell's `layout: 'bleed'`. Set `immersive: true` (with `pageTitle`, `backHref: '/chat'`) on the mobile conversation route.
- Rewrite `ChatWorkspace.svelte`, `ChannelList.svelte`, `Conversation.svelte` header, and the dialogs' entry points:
  - Desktop: 260px resizable sidebar (220–360px, width persisted) + message pane, no outer padding, no card borders (`border-r border-line` only).
  - Sidebar sections, "+" buttons in headers, "Find…" field, rows, badges, selected indicator, row `⋯` menu (mute, mark read, leave/archive) exactly per S2. Project channels nested under a collapsible project row (remember collapsed state). Side chats grouped with parent label.
  - Footer with the current user and a settings icon that links to `/settings/chat`.
  - Header: icon + name, truncated topic, members avatar-stack button (popover list), channel search icon, `⋯` menu.
- Routing and selection:
  - `/chat` on desktop auto-opens the last visited channel (store id in `localStorage('chat.last')`) else `#general` else the first channel. Empty state only when the user has no channels.
  - On mobile (`< lg`) `/chat` shows the list screen only and `/chat/[channelId]` the conversation only. Use the router, not CSS-only hiding, so the browser back button works. Rows show a one-line last-message preview and time. A top-bar "+" opens a bottom sheet with New message, New channel, Browse channels.
  - Project chat tab (`projects/[id]/chat`) uses the same components with the sidebar limited to that project's channels. On mobile it behaves like `/chat`.
- Move the "Announce new messages" checkbox to a new `Settings → Chat` page (`/settings/chat`, add to the settings navigation and avatar menu). Persist through the existing store (`chat/settings.svelte.ts`).
- Members popover, channel `⋯` menu, New channel, New DM and Browse channels dialogs restyled with U02 primitives (bottom sheets on mobile).
- Keep unread/mention logic, presence dots and WS wiring untouched.

## Out of scope
Message rows and composer (U05, U06).

## Acceptance criteria
- Screenshots `chat-list` (mobile) and `chat-conversation` (desktop, mobile) match S2 in both themes. There is no card inside a card, no three-button row at the top of the sidebar, no "Select a conversation" screen when channels exist.
- Mobile back button returns from conversation to list. Bottom nav is hidden in the conversation and visible in the list.
- Keyboard: arrow keys move through the channel list, Enter opens, `[` collapses the sidebar (when not typing).
- Existing tests `chat-components.test.ts`, `side-chats.test.ts`, `chat-typing-presence-read.test.ts`, `e2e/tests/chat.spec.ts`, `journey-05-chat-interactions.spec.ts` are updated where selectors changed and pass.
- Axe clean in both themes.
