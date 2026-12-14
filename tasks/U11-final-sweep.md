# U11 — Final UI sweep

**Depends on:** U04–U09 (U10 if done) · **Docs:** `docs/UI_DESIGN_SYSTEM.md` §9, §10, §11

## Goal
Find and fix whatever still looks off, enforce the rules mechanically, and leave the repo with checks that keep it from regressing.

## Scope
- Run `pnpm ui:shots` and review **every** screen at both viewports and both themes against `docs/UI_SCREENS.md`. Write findings as a checklist in the PR description, then fix them. Typical things to catch: clipped text, uneven spacing, a leftover bordered card, low-contrast subtle text, unreadable disabled states, touch targets under 32px (40px on coarse), unstyled scrollbars, flash of unstyled content, icon sizes mixed.
- Banned pattern lint: add `scripts/check-ui-rules.mjs` run by `pnpm lint:ui` and included in `pnpm lint`. It fails on, in `apps/web/src/**/*.svelte` (allowlist inside `components/ui/` where relevant):
  - hard-coded colours (`#hex`, `rgb(`, `hsl(`), outside `tokens.css`/`accents.css`;
  - `border border-border` on elements other than `input|select|textarea|button` and elements carrying `data-control`;
  - `opacity-0` without `group-hover:`/`focus` counterpart on an element with `absolute`/`fixed` positioning (heuristic warning is enough);
  - `!important` outside `app.css` utility layers;
  - `inline-flex min-h-` raw buttons;
  - `max-w-5xl` in the shell layout.
  Document each rule in the script header with the reason and how to opt out (a comment `ui-rules-ignore: reason`).
- Accessibility: run `e2e/a11y/routes.spec.ts` in dark and light (parametrise through an env var `A11Y_THEME`), fix issues. Verify keyboard-only flows: sign in → chat send → open a note → create a task. Verify focus rings in both themes on every interactive primitive. Verify `prefers-reduced-motion`, `forced-colors` and 200% zoom / 320px width reflow on three key screens.
- Performance: check the web build size did not grow by more than ~60 KB gzip excluding the font; font loaded with `font-display: swap`. Lighthouse is optional.
- PWA: update icons/theme-color/manifest `background_color` if they used old values. `pwa.spec.ts` passes.
- Documentation: update `docs/FRONTEND_DESIGN.md` (remove the superseded rules instead of just pointing), `docs/TESTING_AND_CI.md` (mention `ui:shots`, `lint:ui`, theme matrix), mark all U tasks `done` in `tasks/UI_STATUS.md`.
- Run the whole pipeline: `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e && pnpm build`.

## Acceptance criteria
- All commands above are green.
- Final screenshot set committed nowhere; a contact-sheet summary (optional) attached to the PR description.
- No banned patterns remain, enforced by `pnpm lint:ui`.
- Both themes look intentional on every screen. Someone seeing the app for the first time can find chat, notes, a task board and settings without instructions.
