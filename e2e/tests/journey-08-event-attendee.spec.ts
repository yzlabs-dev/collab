import { expect, test } from '@playwright/test';
import { CSRF_HEADERS, E2E_ORIGIN } from '../support/api';
import { expectNoSeriousA11yViolations } from '../utils/axe';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { signInAsUser } from '../utils/user-session';

test('E2E-08: an attendee sees a project event and is notified', async ({
  page,
  context,
  browser,
}) => {
  const stamp = Date.now();
  const title = `Attendee event ${stamp}`;
  const member = { email: `e2e-attendee-${stamp}@example.com`, name: `Attendee ${stamp}` };

  const memberContext = await browser.newContext();
  const memberUser = await signInAsUser(memberContext, member);

  await signInAsBootstrapAdmin(context);
  const projectResponse = await context.request.post(`${E2E_ORIGIN}/api/v1/projects`, {
    headers: CSRF_HEADERS,
    data: { name: `Attendee project ${stamp}`, memberIds: [memberUser.id] },
  });
  expect(projectResponse.status(), await projectResponse.text()).toBe(201);
  const project = (await projectResponse.json()) as { id: string };

  const start = Date.now() + 3 * 60 * 60 * 1000;
  const eventResponse = await context.request.post(`${E2E_ORIGIN}/api/v1/calendar/events`, {
    headers: CSRF_HEADERS,
    data: {
      projectId: project.id,
      title,
      description: 'Journey event',
      startsAt: start,
      endsAt: start + 60 * 60 * 1000,
      attendeeIds: [memberUser.id],
      reminderOffsets: [10],
    },
  });
  expect(eventResponse.status(), await eventResponse.text()).toBe(201);

  const memberPage = await memberContext.newPage();
  await memberPage.goto('/calendar');
  await expect(memberPage.getByRole('button', { name: new RegExp(title) }).first()).toBeVisible({
    timeout: 20_000,
  });
  await expectNoSeriousA11yViolations(memberPage);

  await memberPage.goto('/notifications');
  const row = memberPage.getByRole('list', { name: 'Notifications' }).getByRole('listitem');
  await expect(row.filter({ hasText: title })).toBeVisible({ timeout: 20_000 });

  await memberContext.close();
  void page;
});
