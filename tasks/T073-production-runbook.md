# T073 — Production runbook

**Phase:** 6 · **Depends on:** T007, T062 · **Requirements:** NFR, D27, D28

## Read first
`AGENTS.md`, `docs/ARCHITECTURE.md` §5, §12, `docs/TESTING_AND_CI.md` §8, §10, `docs/NOTIFICATIONS_AND_EVENTS.md` §6.4.

## Goal
Everything needed to take the app live on the owner's Cloudflare domain, written down and scripted where possible, plus the production deploy workflow.

## Scope
- `.github/workflows/deploy.yml` per `TESTING_AND_CI.md` §8 (GitHub environment `production`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; build → apply D1 migrations remotely → `wrangler deploy` → smoke test → failure guidance).
- `docs/RUNBOOK.md` (new) with exact, verified steps for:
  1. Cloudflare resources: D1 database, R2 bucket (private), KV namespace, three queues (+ dead-letter queues), Durable Object migrations, cron triggers; and the corresponding `wrangler.jsonc` IDs.
  2. Custom domain and route on the Worker for the owner's zone: attach `collab.yzlabs.dev` (single hostname), HTTPS settings.
  3. Google Cloud OAuth consent screen and web client: authorized redirect URI `https://collab.yzlabs.dev/api/v1/auth/google/callback`, publishing status (note that "testing" mode limits users and token lifetime), `GOOGLE_CLIENT_ID`/`SECRET`.
  4. Email: choose and configure the sender domain (A from `DECISIONS` D27): add the provider's domain, DNS records for SPF, DKIM and DMARC in Cloudflare DNS, verify, set `EMAIL_FROM=notifications@<domain>` (for example `notifications@yzlabs.dev`) and `EMAIL_REPLY_TO=<admin address>`, send a test invite.
  5. VAPID key generation (command to run once), storing the private key as a secret, public key as a var.
  6. Secrets: `wrangler secret put` for each secret; non-secrets in config. Checklist of every variable in `ARCHITECTURE.md` §5.
  7. First deploy: migrations, bootstrap admin sign-in with `BOOTSTRAP_ADMIN_EMAIL`, inviting the second user, installing the PWA on a phone and enabling push.
  8. Rollback: `wrangler rollback` / previous version, D1 Time Travel restore (verify current availability and retention), what is and isn't reversible.
  9. Routine ops: viewing logs, inspecting `email_log`, checking queue backlogs and DLQs, rotating secrets, rotating VAPID keys (requires re-subscription), adding/removing admins, offboarding a member.
  10. Backup guidance: periodic D1 export and R2 backup approach (verify what's supported).
  11. Cost and limits watchlist (Workers requests, DO duration, D1 rows, R2 storage, Queues operations) with where to check each.
- Production checklist as a `docs/GO_LIVE_CHECKLIST.md` (security headers verified, CSP no violations, rate limits active, no test routes, migrations applied, secrets set, admin sign-in works, invite email deliverable, push works on Android and desktop, iOS home-screen push verified, accessibility report reviewed).
- Verify every command in the runbook against current Wrangler docs. Don't paste commands from memory.

## Out of scope
Staging environment, error tracking service, infrastructure-as-code beyond `wrangler` config.

## Files you own
`.github/workflows/deploy.yml`, `docs/RUNBOOK.md`, `docs/GO_LIVE_CHECKLIST.md`, `scripts/ops/*` (optional helpers).

## Acceptance criteria
- A person with Cloudflare, Google Cloud and domain access can go from an empty account to a running production app by following the runbook alone (dry-run it, ideally in a scratch account, and note discrepancies fixed).
- The deploy workflow stops on migration failure and posts rollback instructions in the job summary.
- The go-live checklist is complete and signed off in the PR.

## Tests
Dry run documented in the PR. Smoke test script `scripts/ops/smoke.sh` run by the workflow (health, `/`, manifest, security headers).
