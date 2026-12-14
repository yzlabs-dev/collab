# UI redesign: how to run it

1. Give the agent `AGENTS.md` §12, `docs/UI_DESIGN_SYSTEM.md`, `docs/UI_SCREENS.md` and one task file at a time.
2. Run U00 first, then capture the "before" set: `pnpm ui:shots` and copy `.ui-shots/` to `.ui-shots-before/`.
3. Then U01, U02, U03. After those, chat (U04–U06), notes (U07–U08) and U09 are independent.
4. Each task must end with the agent viewing its screenshots in both themes and both viewports.

`pnpm ui:shots` options (environment variables):

- `UI_SCREENS=chat-conversation,notes-editor` limits the screens
- `UI_THEMES=dark` or `light`
- `UI_VIEWPORTS=mobile` or `desktop`

If a task drifts, tell the agent to re-read the wireframe for that screen and compare it with the screenshot, listing the differences before fixing them.
