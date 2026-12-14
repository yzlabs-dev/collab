# U03 — App shell and navigation

**Depends on:** U02 · **Docs:** `docs/UI_SCREENS.md` S1, `docs/UI_DESIGN_SYSTEM.md` §4, §8

## Goal
A modern shell: collapsible sidebar, calm top bar, five-item mobile nav, full-bleed mode for chat and notes, and a proper "Me" hub on mobile.

## Scope
- Rewrite `apps/web/src/routes/(app)/+layout.svelte` per S1:
  - Desktop sidebar 232px expanded / 56px collapsed with tooltips, default collapsed at 1024–1279 and expanded from 1280, user toggle persisted in `localStorage('shell.sidebar')`.
  - Nav order: Home, Chat, My work, Projects, Calendar. Section "Your projects" listing project links (no duplicate "Projects" heading). Admin section (Members, Invites) for admins. Footer collapse toggle.
  - Top bar 48px/52px, search field, bell, avatar-only menu button. Avatar menu items per S1 (Profile, Devices, Notifications, Theme radio items, Install app, Sign out). Theme items call the existing theme store.
  - Mobile bottom nav with exactly five items: Home, Chat (unread badge), Projects, Calendar, Me. Remove Settings and My work from the bottom bar.
- **Full-bleed mode:** pages can opt in through route data (`export const load = () => ({ layout: 'bleed' })`). The shell reads `page.data.layout` and renders `<main>` without padding or max width and with `height: calc(100dvh - topbar)`. Default stays padded `px-4 lg:px-8`, content width as each page defines (remove the global `max-w-5xl`; give pages their own max widths via a `PageContainer` component with `size="sm|md|lg|full"`, and apply it to existing pages with the current width as default `lg`).
- **Immersive mode:** pages can also set `immersive: true` (conversation, note editor) so the mobile bottom nav is hidden and the top bar shows a back arrow and the page title (provide `pageTitle` and `backHref` through route data or a small store). Implement the mechanism and wire it up with placeholders now. U04 and U08 set the flags.
- Mobile search: the top bar shows a search icon that opens a full-screen search sheet using the existing `SearchBox` logic.
- `/me` becomes a hub (S1 mobile): rows for My tasks, Todos, Notes, Documents, Reminders, Settings, Admin (admins). On desktop `/me` keeps a sensible overview (reuse existing summary tiles) with the same links.
- Offline banner becomes a slim bar under the top bar (S6).
- Keep skip link, landmarks, `aria-current`, focus management on navigation.

## Out of scope
Chat and notes internals, board, other pages' own styling.

## Acceptance criteria
- Screenshots `shell-home` and `me-hub` for all viewports and themes match S1. The mobile bottom nav has five items and does not overflow at 360px width.
- Sidebar collapse and expansion works by mouse and keyboard, the state persists, tooltips appear on focus for icons.
- Pages that do not opt in look the same as before except for the new chrome.
- `e2e/tests/guard.spec.ts`, `pwa.spec.ts`, `e2e/a11y/routes.spec.ts` pass in both themes.
- No bordered boxes around search, bell or avatar button in the top bar (search field excepted, it is a control).
