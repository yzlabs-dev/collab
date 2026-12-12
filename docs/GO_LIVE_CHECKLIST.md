# Go-live checklist

Production: `https://collab.yzlabs.dev`
Worker: `collab-api` (Wrangler environment `production`)
Runbook: `docs/RUNBOOK.md`

Complete every item in order. An unchecked item blocks go-live. Record evidence
(command output, dashboard screenshot name, or a link) next to the item so the
sign-off does not depend on memory.

**Deployment under review:** commit `________________` · Worker version
`________________` · date `________________`

## 1. Infrastructure and configuration

- [ ] Workers Paid plan active; D1/Queues/Durable Objects available.
- [ ] D1 `collab` exists and `wrangler d1 info collab` shows
      `version: production`.
- [ ] D1 ID is pasted into `env.production.d1_databases[0].database_id`.
- [ ] R2 bucket `collab-files` exists; no public `r2.dev` URL and no custom
      domain attached.
- [ ] KV namespace `collab` exists; its ID is pasted into
      `env.production.kv_namespaces[0].id`.
- [ ] Queues `collab-events`, `collab-push`, `collab-email` exist.
- [ ] DLQs `collab-events-dlq`, `collab-push-dlq`, `collab-email-dlq` exist
      and are referenced by their consumers.
- [ ] `Durable Object` classes `ChannelDO` and `UserDO` exist after the first
      deploy; migration tag `v1` was not edited.
- [ ] Four cron triggers are attached and have fired in the last 24 hours
      (or the deployment is less than 24 hours old).
- [ ] `grep -n 'REPLACE_WITH_' apps/api/wrangler.jsonc` prints nothing.

## 2. Domain, TLS and routing

- [ ] `yzlabs.dev` zone is active on Cloudflare and uses Cloudflare nameservers.
- [ ] `collab.yzlabs.dev` is attached as a Custom Domain to `collab-api`;
      certificate status is active.
- [ ] No conflicting CNAME existed before attach; no `www` host is expected.
- [ ] SSL/TLS mode is Full (strict); Always Use HTTPS is on; minimum TLS 1.2.
- [ ] Rocket Loader is off (it can change script loading and break the
      hash-based CSP).
- [ ] `https://collab.yzlabs.dev/` serves the SPA and a deep link such as
      `/projects/example` serves the SPA, not a 404.
- [ ] `https://collab.yzlabs.dev/api/v1/health` returns
      `{"ok":true,"time":…}`.
- [ ] Unknown `/api/v1/...` paths return the JSON `not_found` envelope, not the
      SPA shell.
- [ ] `workers.dev` and preview URLs are disabled; only the custom domain
      serves the app.

## 3. OAuth

- [ ] Google Cloud project has the `collab` consent screen with authorized
      domain `yzlabs.dev`.
- [ ] Requested scopes are exactly `openid`, `email`, `profile`.
- [ ] OAuth client type is **Web application**.
- [ ] Authorized redirect URI is exactly
      `https://collab.yzlabs.dev/api/v1/auth/google/callback`.
- [ ] Publishing status is understood: Testing → add test users and note the
      100-user cap / 7-day rule (with the basic-profile exception); Production →
      no test-user list. Decision recorded: `________________`.
- [ ] `GOOGLE_CLIENT_ID` is set in production vars; `GOOGLE_CLIENT_SECRET` is
      set as a Worker secret.
- [ ] A private-window Google sign-in with the admin account succeeds.

## 4. Email: SPF, DKIM, DMARC

- [ ] Resend domain `yzlabs.dev` is **Verified** (or the From address matches a
      verified subdomain).
- [ ] SPF TXT record exists at the return-path name (`send.…`) and includes
      Resend's include.
- [ ] DKIM record (`resend._domainkey.…`) exists and Resend shows DKIM verified.
- [ ] Mail-related CNAMEs are DNS-only (grey cloud); MX/TXT are not proxied.
- [ ] DMARC TXT exists at `_dmarc.yzlabs.dev`; policy is `p=none` during
      verification, with a real `rua` mailbox.
- [ ] `EMAIL_FROM=notifications@yzlabs.dev` and `EMAIL_REPLY_TO` points at the
      admin's real address.
- [ ] `RESEND_API_KEY` is set as a Worker secret; old keys are revoked.
- [ ] A real invite message is delivered (not spam) and its raw headers show
      `spf=pass`, `dkim=pass`, `dmarc=pass`.
- [ ] `email_log` shows the invite as `sent` with a provider message id.
- [ ] The invite link works and binds to the invited Google email.

## 5. Secrets and non-secret variables

- [ ] `wrangler secret list --env production` shows exactly:
      `GOOGLE_CLIENT_SECRET`, `COOKIE_SIGNING_SECRET`, `RESEND_API_KEY`,
      `VAPID_PRIVATE_KEY` (plus any later rotations).
- [ ] `COOKIE_SIGNING_SECRET` is at least 32 random bytes, generated once and
      stored in the password manager.
- [ ] `APP_ORIGIN=https://collab.yzlabs.dev`, `APP_NAME=collab`,
      `ENVIRONMENT=production`.
- [ ] `BOOTSTRAP_ADMIN_EMAIL` matches the owner's Google account and has been
      used to bootstrap the admin.
- [ ] `EMAIL_FROM`, `EMAIL_REPLY_TO`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`,
      `ESCALATION_DELAY_MINUTES` are set.
- [ ] `GOOGLE_OAUTH_BASE_URL` and `GOOGLE_JWKS_URL` are **not** set in
      production.
- [ ] No secret is present in the repository, CI logs, job summaries or chat.

## 6. Security

- [ ] Smoke test passes with production assertions:
      `BASE_URL=https://collab.yzlabs.dev SMOKE_EXPECT_PRODUCTION=1 ./scripts/ops/smoke.sh`.
- [ ] Security headers are present on `/` and `/api/v1/health`:
      `Content-Security-Policy`, `Strict-Transport-Security`,
      `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- [ ] CSP has `default-src 'self'`, `frame-ancestors 'none'`, `base-uri 'self'`,
      and **no** `'unsafe-inline'` in `script-src`.
- [ ] CSP causes zero violations in the browser console on `/`, login, a
      project, a task, chat, notes, and settings (dark and light theme).
- [ ] Rate limits are active: 21 rapid requests to
      `/api/v1/auth/google/start` from one IP produce `429 rate_limited` with
      `Retry-After`.
- [ ] No test routes in production: `/api/v1/openapi.json` returns 404, and the
      production bundle check (`pnpm check:bundle`) passed in CI.
- [ ] HSTS, cookies (`HttpOnly`, `Secure`, `SameSite=Lax`) and CSRF headers
      verified in DevTools.
- [ ] `workers.dev`/preview URLs do not expose the app.
- [ ] Cloudflare API token used by CI is scoped to this account/zone and has no
      unrelated permissions.

## 7. Data and migrations

- [ ] `wrangler d1 migrations list collab --remote` shows no unapplied
      migrations.
- [ ] The migration that was applied last is reviewed: new columns are nullable
      or have defaults; no destructive change was merged in one deploy.
- [ ] One weekly `wrangler d1 export` backup exists outside Cloudflare and has
      been opened/verified (or a scratch restore succeeded).
- [ ] Time Travel is confirmed available for `collab` (30 days on Paid).
- [ ] R2 backup copy exists, or the owner has explicitly accepted the R2
      durability/backup trade-off.
- [ ] A restore drill has been performed on a scratch database, not production.

## 8. Auth, onboarding and permissions

- [ ] Bootstrap request (`curl -i /api/v1/me` without a cookie) returned 401 and
      created exactly one admin plus workspace `#general`.
- [ ] Admin Google sign-in works and lands on the app.
- [ ] The second user receives an invite, accepts it with the same Google email,
      and can sign in.
- [ ] A mismatched Google email is rejected for an invite.
- [ ] A member sees only assigned projects; an admin sees all projects.
- [ ] A private item is invisible to another member **and** to an admin.
- [ ] A public item is visible to project members.
- [ ] Last-admin protection works (demote/disable the only admin is rejected).
- [ ] Disabling a member revokes sessions and sockets immediately.
- [ ] Offboarding runbook step completed for any departing member.

## 9. PWA and push

- [ ] Manifest is served with `name=collab`, `start_url=/`, 192/512 icons and
      maskable icon; install prompt works.
- [ ] Service worker registers and the app shell loads offline; API responses
      and downloads are not cached.
- [ ] VAPID public key endpoint returns 200 with a key.
- [ ] Push works on **Android** (installed PWA, test notification received).
- [ ] Push works on **desktop** Chrome or Edge (installed PWA, test received).
- [ ] Push works on **iOS/iPadOS 16.4+** from a Home Screen web app (not a Safari
      tab); test received.
- [ ] Permission denied / subscription removed flows behave without errors.
- [ ] Notification preferences and the test button are usable with keyboard
      only.

## 10. Accessibility and UX

- [ ] Accessibility report reviewed (T071 or the latest audit); blockers are
      fixed or explicitly deferred with an owner and date.
- [ ] Keyboard-only pass on login, navigation, task board, chat composer and
      settings.
- [ ] Focus is visible; dialogs trap and restore focus; drag-and-drop has a
      non-drag alternative.
- [ ] Status is not conveyed by color alone; text contrast passes in both
      themes.
- [ ] Screen-reader spot check on the task board and chat.

## 11. Operations

- [ ] GitHub environment `production` exists with `CLOUDFLARE_API_TOKEN` and
      `CLOUDFLARE_ACCOUNT_ID`; required reviewers configured if desired.
- [ ] A CI → deploy run on `main` succeeded, including migrations, deploy and
      smoke.
- [ ] A deliberately failed deploy (or dry run) produced the rollback
      instructions in the job summary.
- [ ] `wrangler versions list` and `wrangler deployments list` show the
      production version with the expected commit tag.
- [ ] Workers Logs show invocations after the smoke test; no unexpected errors.
- [ ] Queue metrics show healthy consumers; no messages in any DLQ.
- [ ] Workers spending limit and billing email alert are configured.
- [ ] `docs/RUNBOOK.md` is current for this deployment; any discrepancy found
      during this dry run is fixed in the PR.

## 12. Sign-off

| Role | Name | Date | Decision |
|---|---|---|---|
| Owner / product | | | approve / block |
| Engineering | | | approve / block |
| Security review | | | approve / block |

- [ ] All items above are checked or have a written, owner-approved exception.
- [ ] Exceptions are listed in the PR with a follow-up task.
- [ ] This checklist is signed off in the PR description.
