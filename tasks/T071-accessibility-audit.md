# T071 — Accessibility audit

**Phase:** 6 · **Depends on:** all UI tasks (T015, T016, T017, T025–T029, T031, T033, T034, T043–T050, T063, T065, T067, T070) · **Requirements:** PWA-03, PWA-04

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §3, §10, `docs/TESTING_AND_CI.md` §7.

## Goal
Verify and fix WCAG 2.2 AA conformance across the whole app, and lock it in with automated checks.

## Scope
- Automated: run `@axe-core/playwright` on every top-level route and key dialogs/sheets in both themes. Zero serious/critical violations. Add the checks to CI permanently (a parametrized route list that new routes must join).
- Manual keyboard pass for each feature: tab order, focus visibility, no traps, `Esc` closes overlays and returns focus, skip link, shortcuts don't conflict with screen readers. Record results in `docs/a11y-report.md` (new file, checklist per route).
- Screen reader spot checks (NVDA or VoiceOver) for: kanban moves, chat message list and composer popovers, calendar views, notes editor toolbar, poll voting, notifications. Record findings.
- Contrast audit of tokens in dark and light, including focus rings, borders and disabled states. Fix token values as needed (only `tokens.css`).
- Check reduced-motion, forced-colors, zoom to 200% and 400% reflow, and touch target sizes on mobile widths.
- Verify drag and drop alternatives exist for every drag interaction and are discoverable.
- Fix defects directly where small. File follow-ups in `docs/a11y-report.md` for anything larger, with severity.
- Bundle and performance sanity pass: record shell JS size and Lighthouse numbers for the main routes (goal, not gate).

## Out of scope
New features, visual redesign.

## Files you own
`docs/a11y-report.md`, `e2e/a11y/*`, token and component fixes.

## Acceptance criteria
- CI fails on any serious/critical axe violation.
- Every item in the manual checklist is checked or has a tracked exception with an owner decision.
- All drag interactions are operable without a pointer.

## Tests
The axe suite itself plus regression tests for each defect fixed.
