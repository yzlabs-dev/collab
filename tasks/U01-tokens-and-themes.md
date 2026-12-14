# U01 — Tokens, themes and base styles

**Depends on:** U00 · **Docs:** `docs/UI_DESIGN_SYSTEM.md` §2–4, §10 · **Model note:** best done with the stronger model, it sets the look of everything

## Goal
Replace the colour, type and spacing foundation so the whole app immediately looks quieter and more modern, in dark (default) and light.

## Scope
- `apps/web/src/lib/styles/tokens.css`: implement every token in `UI_DESIGN_SYSTEM.md` §2.1 for both themes (existing names keep their names, new tokens added). Keep radii, spacing, shadow, font variables. Add `--font-sans` starting with `'Inter Variable'`.
- `apps/web/src/app.css`: extend `@theme inline` per §2.2. Add `@custom-variant coarse (@media (pointer: coarse));`. **Remove** the global `@media (pointer: coarse) { button, [role='button'] { min-width/min-height … !important } }` rule. Keep focus-visible and forced-colors rules. Add reduced-motion rule from §7 and the `[data-theme-switching] * { transition: none !important }` rule.
- Install `@fontsource-variable/inter` and import only the latin subset (confirm the package's current import paths). Check the built CSP still allows the font (`font-src 'self'`) and that the font file is part of the precache or at least loads offline after the first visit.
- `apps/web/src/lib/stores/theme.svelte.ts` and `app.html` inline script: keep Dark/Light/System behaviour, set `data-theme`, `color-scheme`, and update `<meta name="theme-color">` to match `--bg` of the active theme. Wrap switches in the `data-theme-switching` attribute for one animation frame.
- Update `apps/web/tests/tokens-contrast.test.ts` to the pair table in `UI_DESIGN_SYSTEM.md` §2.3 (add the new tokens; hex tokens only, rgb tokens are not parsed). Update `tests/theme.test.ts` for the theme-color behaviour.
- Add `border-line`, `bg-surface-hover`, etc. mappings only. **Do not** mass-edit components in this task except where a renamed or removed token breaks them. Later tasks migrate each screen.
- Base element styles in `app.css` `@layer base`: body `text-sm`, headings inherit tokens, `::selection` uses `accent-soft`, scrollbars thin and themed (`scrollbar-width: thin; scrollbar-color: var(--surface-active) transparent`).
- Update `docs/FRONTEND_DESIGN.md` §3 with a one-line pointer to `UI_DESIGN_SYSTEM.md` (the pack already adds it; verify).

## Acceptance criteria
- `pnpm --filter @collab/web test` passes including the updated contrast test, for both themes.
- No component or page contains a hard-coded colour (grep `#[0-9a-fA-F]{3,6}` and `rgb(` in `*.svelte`, only `tokens.css` is allowed).
- With only this task applied, `pnpm ui:shots` screens look visibly calmer: surfaces step darker/lighter, text is Inter, nothing is broken. Compare against `.ui-shots-before/`. Note anything that looks odd for later tasks.
- Switching theme has no flash on reload and no transition storm.
- The touch-size `!important` rule is gone and desktop buttons did not change size.
- Light theme is reviewed with screenshots, not just assumed.
