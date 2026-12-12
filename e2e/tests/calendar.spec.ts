import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';

test('calendar event can be created, edited and cancelled', async ({ page, context }) => {
  const stamp = Date.now();
  const title = `Calendar event ${stamp}`;
  const updated = `Calendar event updated ${stamp}`;

  await signInAsBootstrapAdmin(context);
  await page.goto('/calendar');
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'New event' }).click();
  const create = page.getByRole('dialog', { name: 'New event' });
  await create.getByLabel('Title').fill(title);
  await create.getByLabel('Location').fill('Room 4');
  await create.getByLabel('Meeting link').fill('https://meet.example.com/e2e');
  await expect(create.getByLabel('Reminder 1 (minutes before)')).toHaveValue('15');
  await create.getByLabel('Description').fill('Journey event');
  await create.getByRole('button', { name: 'Create event' }).click();
  await expect(create).not.toBeVisible();

  const eventButton = page.getByRole('button', { name: new RegExp(title) }).first();
  if (!(await eventButton.isVisible())) {
    const more = page.getByRole('button', { name: /more on Dec/ }).first();
    if (await more.isVisible()) await more.click();
  }
  await expect(eventButton).toBeVisible();
  await eventButton.click();

  const details = page.getByRole('dialog', { name: title });
  await expect(details.getByRole('link', { name: 'Join meeting' })).toHaveAttribute(
    'href',
    'https://meet.example.com/e2e',
  );
  await expect(details.getByText('15 min before')).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await details.getByRole('button', { name: 'Edit event' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit event' });
  await edit.getByLabel('Title').fill(updated);
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).not.toBeVisible();

  const updatedButton = page.getByRole('button', { name: new RegExp(updated) }).first();
  await expect(updatedButton).toBeVisible();
  await updatedButton.click();

  const cancelledDetails = page.getByRole('dialog', { name: updated });
  await cancelledDetails.getByRole('button', { name: 'Cancel event' }).click();
  await cancelledDetails.getByRole('button', { name: 'Yes, cancel event' }).click();
  await expect(cancelledDetails.getByText('Cancelled', { exact: true })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});
