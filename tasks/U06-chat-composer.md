# U06 — Chat composer and popovers

**Depends on:** U05 · **Docs:** `docs/UI_SCREENS.md` S2 "Composer", `docs/UI_DESIGN_SYSTEM.md` §6, §8, §9

## Goal
A clean, one-line-by-default composer with a "+" menu and a send icon. No permanent helper text. Polished `@` and `/` popovers.

## Scope
- Rewrite the markup and styling of `Composer.svelte` (720 lines today; keep its logic for drafts, pending attachments, mention and command handling, typing events, send/queue behaviour).
- Layout per S2: rounded container with the control border, textarea without its own border and auto-growing from 1 to 8 lines, "+" menu button on the left, emoji and send icon button on the right. Send button disabled and muted when empty.
- "+" menu items: Upload file, Share document (DMs only), Poll (inserts `/poll "Question" "Option A" "Option B"` template with the cursor in the first quote), Reminder (inserts `/remind me in 30m `). Menu footer shows the tip: "Type @ to mention, / for commands. Shift+Enter for a new line". Remove the permanent paragraph, the separate "Share document" button and the text "Send" button.
- First-use hint: a tooltip on the textarea once (flag `localStorage('chat.composerHint')`).
- Pending attachments: chips row above the textarea inside the container with remove and progress, errors inline in `text-danger text-xs`.
- Mention popover and command palette: restyle to recipes (anchored above caret, `w-72`/`w-80`, `max-h-64`, rows with avatar or icon, selected row `bg-surface-active`, section labels). Keep `role="listbox"`, `aria-activedescendant`, result-count live region and debounce.
- `CommandPreview` shows as a compact inline strip above the container only while a command is being typed.
- Drag-over state overlay for the whole message pane (dashed accent border, "Drop files to attach").
- Mobile: composer margins `mx-2 mb-2` plus safe-area padding, keyboard-aware (does not hide behind the on-screen keyboard), `enterkeyhint="send"`; Enter inserts a newline on coarse pointers (send via the button). Desktop keeps Enter to send, Shift+Enter newline.
- `DocumentSharePicker` becomes a dialog/sheet with a searchable list using U02 primitives.

## Acceptance criteria
- Screenshots `chat-conversation` and `chat-composer-mention` (both viewports, both themes) match S2. The composer is a single rounded control, 44px tall when empty, no helper paragraph.
- All sending paths still work: text, mention, slash command, attachment, shared document, retry. `e2e/tests/chat.spec.ts` and `journey-05-chat-interactions.spec.ts` pass with updated selectors. Unit tests `chat-components.test.ts`, `chat-attachments.test.ts`, `mentions.test.ts` pass.
- Keyboard: `@` and `/` popovers fully operable, `Esc` closes without clearing the text, focus returns to the textarea after the "+" menu closes.
- Axe clean in both themes. Send button has an accessible name ("Send message").
