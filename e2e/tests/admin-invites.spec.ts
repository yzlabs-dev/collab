import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';

test('admin invites, sees the email status, resends and revokes', async ({ page, context }) => {
  await signInAsBootstrapAdmin(context);
  const email = `e2e-invite-${Date.now()}@example.com`;

  await page.goto('/admin/invites');
  await expect(page.getByRole('heading', { name: 'Invites' })).toBeVisible();

  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Send invite', exact: true }).click();

  const row = page.getByRole('row', { name: new RegExp(email) });
  await expect(row).toBeVisible();
  await expect(row).toContainText('open');
  // The queue consumer writes email_log after the API responds.
  await expect(row).toContainText('sent', { timeout: 15_000 });

  await page.getByRole('button', { name: `Resend invite for ${email}` }).click();
  await expect(row).toContainText('2×');

  await page.getByRole('button', { name: `Revoke invite for ${email}` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Revoke this invite?')).toBeVisible();
  await dialog.getByRole('button', { name: 'Revoke invite' }).click();

  await expect(row).toContainText('revoked');
  await expect(page.getByRole('button', { name: `Resend invite for ${email}` })).toHaveCount(0);
});
