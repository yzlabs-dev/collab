import { expect, test } from '@playwright/test';
import {
  inviteLinkFrom,
  waitForEmail,
  CSRF_HEADERS,
  E2E_ORIGIN,
  setOAuthIdentity,
} from '../support/api';
import { expectNoSeriousA11yViolations } from '../utils/axe';
import { signInAsBootstrapAdmin } from '../utils/admin-session';

test('E2E-01: invited member signs in through the OAuth stub and lands in the app', async ({
  context,
  browser,
}) => {
  const stamp = Date.now();
  const member = {
    email: `e2e-oauth-member-${stamp}@example.com`,
    name: `OAuth Member ${stamp}`,
  };

  await signInAsBootstrapAdmin(context);
  const inviteResponse = await context.request.post(`${E2E_ORIGIN}/api/v1/admin/invites`, {
    headers: CSRF_HEADERS,
    data: { email: member.email },
  });
  expect(inviteResponse.status(), await inviteResponse.text()).toBe(201);

  const email = await waitForEmail(context.request, member.email);
  const link = inviteLinkFrom(email);

  const memberContext = await browser.newContext();
  await setOAuthIdentity(memberContext, member);
  const memberPage = await memberContext.newPage();
  await memberPage.goto(link);

  await expect(memberPage.getByRole('heading', { name: 'Join collab' })).toBeVisible();
  const masked = `${member.email.slice(0, 1)}***@${member.email.split('@')[1]}`;
  await expect(memberPage.getByText(masked)).toBeVisible();
  await expectNoSeriousA11yViolations(memberPage);

  await memberPage.getByRole('link', { name: /continue with google/i }).click();

  // Stub authorize → API callback → app shell.
  await expect(memberPage).not.toHaveURL(/\/login|\/invite/, { timeout: 30_000 });
  await expect(memberPage.getByRole('heading', { level: 1 })).toContainText(
    new RegExp(`Welcome back, ${member.name.split(' ')[0]}`),
  );
  await expect(memberPage.getByRole('button', { name: 'Account menu' })).toBeVisible();
  // Members do not get the admin navigation.
  await expect(memberPage.getByRole('navigation', { name: 'Admin' })).toHaveCount(0);
  await expectNoSeriousA11yViolations(memberPage);

  await memberContext.close();
});
