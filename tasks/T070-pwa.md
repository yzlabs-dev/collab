# T070 — PWA

**Phase:** 6 · **Depends on:** T004, T061 · **Requirements:** PWA-01

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §9, `docs/NOTIFICATIONS_AND_EVENTS.md` §5.2–5.3.

## Goal
Installable, resilient PWA with a safe service worker and good install UX.

## Scope
- `static/manifest.webmanifest` per §9 (name, short_name, start_url, scope, standalone, dark background and theme colors, 192/512 and maskable icons, shortcuts "New task" and "Chat"). Generate placeholder icons from a single source SVG with a script (replaceable branding). Link the manifest and theme-color meta in `app.html`.
- Extend `src/service-worker.ts` (created in T061): precache the app shell using SvelteKit's `$service-worker` build manifest, navigation fallback to cached `index.html` when offline, **never cache `/api/*` or file downloads/previews**, versioned cache cleanup on activate, `skipWaiting` only through the user-prompted update flow.
- Update flow: detect a waiting worker, show a toast "New version available — Reload" (button), don't auto-reload while the user has unsent drafts (composer or editor dirty state).
- Install UX: capture `beforeinstallprompt`, "Install app" entry in the user menu, hide when installed. iOS hint (Share → Add to Home Screen) shown once per device, dismissible, in settings and on the notifications settings page.
- Offline: app shell opens, offline banner (shared with the chat banner), failing requests show friendly errors. No offline data editing.
- App badge sync with unread count via the Badging API where available.
- Lighthouse PWA checks (or equivalent) documented as a manual step with results in the PR.

## Out of scope
Push internals (T061), offline editing, background sync.

## Files you own
`apps/web/static/manifest.webmanifest`, icons, `src/service-worker.ts` (caching and update parts), `lib/features/pwa/*`.

## Acceptance criteria
- The app is installable on Chrome desktop and Android, and the manifest validates.
- Offline reload shows the shell and offline banner, never stale user data.
- No API response is ever served from the SW cache (test by inspecting caches).
- Updating the app shows the update toast and the new version activates only after the user chooses to reload.

## Tests
Playwright: E2E-11 (manifest, SW registered, offline shell). Unit tests for the SW routing logic (extract pure functions).
