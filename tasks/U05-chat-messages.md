# U05 — Chat messages

**Depends on:** U04 · **Docs:** `docs/UI_SCREENS.md` S2 "Message rows", `docs/UI_DESIGN_SYSTEM.md` §6, §9

## Goal
Messages read like Discord: compact, grouped, with a floating hover toolbar that takes no space. Fix the large gaps between messages.

## Known root causes (from the current code)
- `MessageItem.svelte` renders the action row with `opacity-0 group-hover:opacity-100`, so its height is always reserved. Touch devices make it taller through the global `button` min-height rule (removed in U01).
- Message body spacing comes from the Markdown renderer and `mt-*` utilities. Single newlines and paragraphs must not add 1em margins.

## Scope
- Rewrite `MessageItem.svelte`, `MessageList.svelte`, `PendingMessageItem.svelte`, `commands/SystemMessageItem.svelte`, `read/SeenBy.svelte`, `typing/TypingIndicator.svelte`, and the message styling for `mentions/MentionBody.svelte` and `lib/markdown/markdown.css` (chat variant `.markdown-chat`):
  - Row anatomy, grouping rule (same author, under 5 minutes, same day), spacing rhythm, avatar 36px, header, tabular times, follow-up hover time in the gutter.
  - Floating hover toolbar: `absolute`, visible on `group-hover` and `group-focus-within`, buttons React / Edit (own) / More. **No layout space reserved.** `More` menu: Copy link, Edit (own), Delete (own, or admin where allowed) with the confirm dialog.
  - Mobile: long-press opens a bottom sheet with quick reactions, Copy, Edit, Delete. Tap on empty area closes. Provide a visible fallback for keyboard users (focus the row, press `Enter` or `Shift+F10` to open the same menu).
  - Reaction pills and add-reaction popover, own-reaction highlight, counts.
  - Mention chips, viewer-mention highlight with accent edge, edited marker inline, deleted placeholder, pending and failed states with Retry/Delete ghost buttons.
  - Day separators, "New" unread divider, "Jump to latest" pill with unread count, scroll behaviour unchanged.
  - System messages one-line style, attachments (image thumbnails 12px radius max 320×240, file chips), `PollCard` restyle (rows with result bars, text percentages) per S2.
  - Seen-by avatars 16px, typing indicator with reserved 20px height.
- Chat Markdown: tight margins (`p { margin: 0 } p + p { margin-top: .5rem }`), `white-space: pre-wrap` only where the renderer relies on it, code blocks `bg-surface rounded-lg`, blockquote left edge `border-line`, links `text-accent-fg`.
- Remove edit-form chrome weight: inline editing uses the composer-style box with Save (primary, `sm`) and Cancel (ghost, `sm`), `Esc` cancels, `Enter` saves.
- Do not change message ordering, grouping data, optimistic update logic, WebSocket handling or the accessible log semantics (`role="log"`, polite announcements).

## Acceptance criteria
- Screenshot `chat-conversation` desktop and mobile in both themes: no vertical gap larger than the rhythm in S2 between messages of one author; hovering a row shows the toolbar without moving any other element (verify with two screenshots, hovered and not hovered, same positions).
- A grep for `opacity-0` in `features/chat` finds no element that reserves space.
- Multi-paragraph and single-newline messages render without tall gaps.
- Long-press sheet works on a touch viewport (Playwright with `hasTouch`), keyboard access to the same actions works.
- `chat-attachments.test.ts`, `polls.test.ts`, `mentions.test.ts`, `messages-store.test.ts`, `e2e/tests/chat.spec.ts` pass. Axe clean in both themes.
