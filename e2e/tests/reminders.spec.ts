import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';

function localDateTimeInput(offsetDays: number): string {
  const date = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T10:00`;
}

test('E2E-06: create, list and cancel a personal reminder', async ({ page, context }) => {
  const stamp = Date.now();
  const text = `E2E reminder ${stamp}`;
  await signInAsBootstrapAdmin(context);

  await page.goto('/me/reminders');
  await expect(page.getByRole('heading', { name: 'Reminders' })).toBeVisible();

  await page.getByLabel('What').fill(text);
  await page.getByLabel('When').fill(localDateTimeInput(2));
  await page.getByRole('button', { name: 'Add reminder' }).click();

  await expect(page.getByText('Reminder created.', { exact: true })).toBeVisible();
  await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page
    .getByRole('listitem')
    .filter({ hasText: text })
    .getByRole('button', { name: 'Cancel' })
    .click();

  await expect(page.getByText('Reminder cancelled.', { exact: true })).toBeVisible();
  const past = page.getByRole('region', { name: 'Past' });
  const row = past.getByRole('listitem').filter({ hasText: text });
  await expect(row.getByText(text, { exact: true })).toBeVisible();
  await expect(row.getByText(/Cancelled/)).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});
