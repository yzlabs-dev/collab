import { expect, test } from '@playwright/test';
import { CSRF_HEADERS, E2E_ORIGIN } from '../support/api';
import { appShell } from '../support/pages';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { signInAsUser } from '../utils/user-session';

test('E2E-10: disabling a member signs them out and closes the socket', async ({
  page,
  context,
  browser,
}) => {
  const stamp = Date.now();
  const member = { email: `e2e-disable-${stamp}@example.com`, name: `Disabled ${stamp}` };

  const memberContext = await browser.newContext();
  const memberUser = await signInAsUser(memberContext, member);
  const memberPage = await memberContext.newPage();
  await memberPage.goto('/notifications');
  await expect(memberPage.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();
  await expect(memberPage.getByRole('button', { name: 'Account menu' })).toBeVisible();

  await signInAsBootstrapAdmin(context);
  const response = await context.request.patch(
    `${E2E_ORIGIN}/api/v1/admin/users/${memberUser.id}`,
    { headers: CSRF_HEADERS, data: { status: 'disabled' } },
  );
  expect(response.status(), await response.text()).toBe(200);

  // The socket closes with `sessionRevoked`; the shell must not stay signed in.
  await appShell.expectSignedOut(memberPage);

  // And the revoked session cannot be reused.
  await memberPage.goto('/projects');
  await appShell.expectSignedOut(memberPage);

  await memberContext.close();
  void page;
});
