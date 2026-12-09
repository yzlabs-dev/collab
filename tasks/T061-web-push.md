# T061 — Web push

**Phase:** 5 · **Depends on:** T060 · **Requirements:** NTF-02

## Read first
`AGENTS.md`, `docs/NOTIFICATIONS_AND_EVENTS.md` §5.2–5.3, `docs/DATA_MODEL.md` §7 (`push_subscriptions`), `docs/API_SPEC.md` §14, `docs/DECISIONS.md` §4.

## Goal
Deliver notifications to devices via Web Push when the user isn't actively using the app.

## Scope
- Migration for `push_subscriptions`.
- Research and choose a Web Push implementation that runs on Workers (WebCrypto only, VAPID JWT, RFC 8291 aes128gcm payload encryption). Either a maintained library compatible with Workers or a small in-repo implementation with thorough tests. Record the choice and reasoning in the PR.
- `lib/push/` sender with an interface `PushGateway` and a fake for tests.
- `schedulePush(notification)` implementation: if `UserDO.hasActiveClient()` → skip. Else enqueue `Q_PUSH {notificationId, userId}`.
- `queues/push.ts` consumer: loads active subscriptions, builds the payload (`v`, `id`, `title`, `body` truncated to 120 chars, `url`, `tag`, `type`), sends, and handles results (`201` → `last_success_at`, `push_sent_at`; `404/410` → disable; `429/5xx` → retry with backoff; other `4xx` → increment `failure_count`, disable after 5). Idempotent per `(notificationId, subscriptionId)`.
- Routes: `GET /push/vapid-public-key`, `POST /push/subscriptions` (upsert by endpoint, link to current session), `DELETE /push/subscriptions/:id`, and `POST /push/test` (sends a test notification to the caller's devices only, rate limited).
- Disabling a user or revoking a session disables the related subscriptions (complete the hooks left in T016/T017).
- Hourly cron prunes subscriptions disabled for > 30 days.
- Service worker handlers (`push`, `notificationclick`, `pushsubscriptionchange`) in `apps/web/src/service-worker.ts` (create the file if T070 hasn't; T070 extends it). Skip showing the system notification when a window is focused.
- Client subscription helper `lib/push/subscribe.ts` with feature detection and states: unsupported, needs-install (iOS), permission default/denied/granted, subscribed. Permission is requested only from a user click.

## Out of scope
Settings UI (T063), PWA manifest and install UX (T070), email (T062).

## Files you own
`apps/api/src/lib/push/*`, `queues/push.ts`, `routes/push.ts`, `apps/web/src/service-worker.ts` (push parts), `lib/push/*`.

## Acceptance criteria
- Push payloads are correctly encrypted and accepted by a real push service in manual verification (document the steps; automated tests use the fake gateway).
- No push is sent while the user has an active client. A push is sent when all clients are idle or offline.
- `410` from a push service disables that subscription only.
- Payloads and logs never include full message bodies beyond the 120-char body and never include subscription keys.

## Tests
Unit tests for payload building and result handling, integration tests for the consumer with the fake gateway, active-client decision tests.
