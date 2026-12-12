import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';

test('milestones can be added, reordered by keyboard and completed', async ({ page, context }) => {
  const stamp = Date.now();
  const projectName = `E2E milestones ${stamp}`;
  const first = `Design ${stamp}`;
  const second = `Launch ${stamp}`;

  await signInAsBootstrapAdmin(context);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByLabel('Name').fill(projectName);
  await createDialog.getByRole('button', { name: 'Create project' }).click();
  await page.locator('#main-content').getByRole('link', { name: projectName }).click();

  await page.getByRole('link', { name: 'Milestones', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No milestones yet' })).toBeVisible();

  for (const title of [first, second]) {
    await page.getByRole('button', { name: /New milestone|Add the first milestone/ }).click();
    const dialog = page.getByRole('dialog', { name: 'New milestone' });
    await dialog.getByLabel('Title').fill(title);
    await dialog.getByLabel('Due date').fill('2030-01-15');
    await dialog.getByRole('button', { name: 'Create milestone' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }

  const reorder = page.getByRole('button', { name: `Reorder ${second}`, exact: true });
  await reorder.focus();
  await page.keyboard.press('Enter');
  // The second milestone is last, so only "Move up" is enabled; select it by
  // role instead of depending on initial menu focus.
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect(
    page
      .getByRole('list', { name: 'Milestones in order' })
      .getByRole('heading', { level: 3 })
      .first(),
  ).toHaveText(second);

  await page.getByRole('checkbox', { name: `Mark ${first} as completed` }).check();
  await expect(page.getByRole('checkbox', { name: `Mark ${first} as open` })).toBeChecked();

  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page.getByText('1 of 2 milestones')).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});
