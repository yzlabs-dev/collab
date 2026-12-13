import { expect, test } from '@playwright/test';
import { CSRF_HEADERS, E2E_ORIGIN, runCron } from '../support/api';
import { signInAsBootstrapAdmin } from '../utils/admin-session';

test('E2E-06: a due reminder is delivered and acknowledged in the app', async ({
  page,
  context,
}) => {
  const stamp = Date.now();
  const text = `E2E reminder dispatch ${stamp}`;
  await signInAsBootstrapAdmin(context);

  const remindAt = Date.now() + 60_000;
  const created = await context.request.post(`${E2E_ORIGIN}/api/v1/reminders`, {
    headers: CSRF_HEADERS,
    data: { text, remindAt },
  });
  expect(created.status(), await created.text()).toBe(201);

  await page.goto('/notifications');
  await expect(page.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();

  // Dispatch the per-minute cron at a time after the reminder is due. The
  // resulting activity event travels through the queue to the notification
  // pipeline, which pushes it over the open socket.
  await runCron(context.request, { cron: '* * * * *', now: remindAt + 60_000 });

  const list = page.getByRole('list', { name: 'Notifications' });
  const row = list.getByRole('listitem').filter({ hasText: text });
  await expect(row).toBeVisible({ timeout: 20_000 });

  const done = row.getByRole('button', { name: /^(Done|Acknowledge)$/ });
  await expect(done).toBeVisible();
  await done.click();
  await expect(row.getByText('Acknowledged')).toBeVisible({ timeout: 10_000 });
});
