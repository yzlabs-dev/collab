# T004 — Web scaffold

**Phase:** 0 · **Depends on:** T001, T002 · **Requirements:** PWA-02

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §1–5, §12.

## Goal
A SvelteKit static SPA with Tailwind, design tokens, the dark-default theme, UI primitives wiring and an empty app shell.

## Scope
`apps/web/`:
- SvelteKit with `adapter-static` and `fallback: 'index.html'`; root `+layout.ts` sets `ssr = false`, `prerender = false`.
- Tailwind configured to consume CSS-variable tokens. `src/lib/styles/tokens.css` defines dark (default) and light token sets per `FRONTEND_DESIGN.md` §3. Choose values that meet the contrast rules.
- `app.html` inline script sets `data-theme` before paint (default `dark`) from `localStorage('theme')`. A `theme` store supports Dark, Light, System.
- Install and wrap the headless UI library and icon set. Create `lib/components/ui/` with: Button, IconButton, Input, Textarea, Dialog, Sheet, DropdownMenu, Tooltip, Toast (live region), Avatar, Badge, Tabs, Skeleton, EmptyState. Each with keyboard behavior note and a simple Vitest + Testing Library test.
- App shell: left rail, top bar (search input placeholder, bell placeholder, user menu placeholder), mobile bottom nav, skip link, landmarks, route-based `document.title`. Placeholder routes for Home, Projects, Chat, Calendar, Settings.
- `lib/api/client.ts`: typed `hc<AppType>` client (type-only import from `@collab/api`) with `X-Requested-With: collab`, error normalization to the shared error shape. In development, Vite proxies `/api` to the Worker dev server.
- Basic 404 and error pages.

## Out of scope
Auth screens and guards (T015), real data, service worker and manifest (T070).

## Files you own
Everything under `apps/web/` created here.

## Acceptance criteria
- `pnpm --filter @collab/web build` produces a static build with `index.html` fallback.
- First paint is dark with no flash of light theme on reload.
- Skip link is the first focusable element and works.
- Every primitive is operable by keyboard, has a visible focus ring, and passes an axe check in its test.
- No hard-coded colors outside `tokens.css`.

## Tests
Component tests for Dialog (focus trap, `Esc`), DropdownMenu (arrow keys), Toast (live region), Button (disabled/loading). A test that the theme script defaults to dark.
