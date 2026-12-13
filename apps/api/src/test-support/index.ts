import type { ApiApp } from '../routes/types';
import { cronHandlers } from '../cron';
import {
  clearRecordedEmails,
  clearRecordedPush,
  readRecordedEmails,
  readRecordedPush,
} from './record';
import { oauthStubApp } from './oauth';

/**
 * Development- and test-only endpoints (`docs/TESTING_AND_CI.md` §7).
 *
 * They exist so Playwright can drive real flows without Google, Resend or a
 * push service, and so reminders can be dispatched with a chosen clock. The
 * production bundle drops them: `app.ts` calls this inside
 * `if (__TEST_SUPPORT__)`, which esbuild folds to `false` and tree-shakes.
 * `scripts/ci/check-no-test-routes.mjs` fails the build if that regresses.
 *
 * Mounted under `/api/v1/__test`, which is already routed to the Worker by
 * `run_worker_first`; the CSRF middleware exempts the same prefix so the
 * server-side OAuth token exchange works.
 */
export function registerTestSupportRoutes(app: ApiApp): void {
  app.route('/__test/oauth', oauthStubApp());

  app.get('/__test/emails', async (c) => c.json({ emails: await readRecordedEmails(c.env) }));

  app.delete('/__test/emails', async (c) => c.json({ deleted: await clearRecordedEmails(c.env) }));

  app.get('/__test/push', async (c) => c.json({ pushes: await readRecordedPush(c.env) }));

  app.delete('/__test/push', async (c) => c.json({ deleted: await clearRecordedPush(c.env) }));

  app.post('/__test/cron', async (c) => {
    let body: { cron?: unknown; now?: unknown } = {};
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      // An empty body runs every registered cron handler at the current time.
    }
    const now = typeof body.now === 'number' ? body.now : Date.now();
    const requested = typeof body.cron === 'string' ? body.cron : undefined;
    const schedules = requested
      ? Object.hasOwn(cronHandlers, requested)
        ? [requested]
        : []
      : Object.keys(cronHandlers);
    if (schedules.length === 0) {
      return c.json({ error: 'unknown_cron' }, 422);
    }

    const controller = {
      cron: requested ?? '* * * * *',
      scheduledTime: now,
      noRetry() {},
    } as unknown as ScheduledController;

    const ctx = {
      waitUntil: () => {},
      passThroughOnException: () => {},
    } as unknown as ExecutionContext;

    for (const schedule of schedules) {
      await cronHandlers[schedule]!(controller, c.env, ctx, now);
    }
    return c.json({ ran: schedules, now });
  });
}
