import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';
import { signInAsUser } from '../utils/user-session';

test.setTimeout(60_000);

test('admin creates a project, adds a member; access is membership-based', async ({
  page,
  context,
  browser,
}) => {
  const stamp = Date.now();
  const projectName = `E2E launch ${stamp}`;
  const member = { email: `e2e-member-${stamp}@example.com`, name: `E2E Member ${stamp}` };
  const outsider = { email: `e2e-outsider-${stamp}@example.com`, name: `E2E Outsider ${stamp}` };

  const memberContext = await browser.newContext();
  const outsiderContext = await browser.newContext();
  await signInAsUser(memberContext, member);
  await signInAsUser(outsiderContext, outsider);

  await signInAsBootstrapAdmin(context);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByLabel('Name').fill(projectName);
  await createDialog.getByRole('button', { name: 'Create project' }).click();

  const projectLink = page.locator('#main-content').getByRole('link', { name: projectName });
  await expect(projectLink).toBeVisible();
  await projectLink.click();
  await expect(page.getByRole('heading', { name: projectName, level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Manage members' }).click();
  const manage = page.getByRole('dialog');
  await manage.getByLabel('Find people').fill(member.name);
  await manage.getByRole('button', { name: `Add ${member.name} to the project` }).click();
  await expect(
    manage.getByRole('button', { name: `Remove ${member.name} from the project` }),
  ).toBeVisible();
  await manage.getByRole('button', { name: 'Done' }).click();

  const projectUrl = new URL(page.url());

  const memberPage = await memberContext.newPage();
  await memberPage.goto(projectUrl.href);
  await expect(memberPage.getByRole('heading', { name: projectName, level: 1 })).toBeVisible();

  const outsiderPage = await outsiderContext.newPage();
  await outsiderPage.goto(projectUrl.href);
  await expect(
    outsiderPage.getByRole('heading', { name: "Not found or you don't have access" }),
  ).toBeVisible();
  await expectNoSeriousA11yViolations(memberPage);

  await memberContext.close();
  await outsiderContext.close();
});

test('board moves with the keyboard, and private todos stay private', async ({
  page,
  context,
  browser,
}) => {
  const stamp = Date.now();
  const projectName = `E2E board ${stamp}`;
  const taskTitle = `Keyboard task ${stamp}`;
  const privateTitle = `Private task ${stamp}`;
  const member = { email: `e2e-board-member-${stamp}@example.com`, name: `Board Member ${stamp}` };

  const memberContext = await browser.newContext();
  await signInAsUser(memberContext, member);

  await signInAsBootstrapAdmin(context);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByLabel('Name').fill(projectName);
  await createDialog.getByRole('button', { name: 'Create project' }).click();
  await page.locator('#main-content').getByRole('link', { name: projectName }).click();

  await page.getByRole('button', { name: 'Manage members' }).click();
  const manage = page.getByRole('dialog');
  await manage.getByLabel('Find people').fill(member.name);
  await manage.getByRole('button', { name: `Add ${member.name} to the project` }).click();
  await manage.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('link', { name: 'Board', exact: true }).click();
  await page.getByLabel('Add to To do').fill(taskTitle);
  await page.getByRole('button', { name: 'Add task to To do' }).click();
  await expect(page.getByRole('link', { name: taskTitle })).toBeVisible();

  const moveButton = page.getByRole('button', { name: `Move to… ${taskTitle}` });
  await moveButton.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  const inProgress = page.getByRole('region', { name: /In progress/ });
  await expect(inProgress.getByRole('link', { name: taskTitle })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('button', { name: 'List' }).click();
  await page.getByRole('button', { name: /^Title/ }).click();
  await expect(page.getByRole('columnheader', { name: /Title/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await page.getByRole('button', { name: /^Title/ }).click();
  await expect(page.getByRole('columnheader', { name: /Title/ })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await page.getByLabel('Search tasks').fill('Keyboard');
  await expect(page).toHaveURL(/q=Keyboard/);
  await page.getByLabel('Search tasks').fill('');
  await expect(page).toHaveURL(/\/board$/);
  await expectNoSeriousA11yViolations(page);
  await page.getByRole('button', { name: 'Board' }).click();

  await page.getByRole('button', { name: 'New task' }).click();
  const taskDialog = page.getByRole('dialog');
  await taskDialog.getByLabel('Title').fill(privateTitle);
  await taskDialog.getByRole('radio', { name: /Private/ }).check();
  await taskDialog.getByRole('button', { name: 'Create task' }).click();
  await page.getByRole('link', { name: privateTitle }).click();

  const sheet = page.getByRole('dialog');
  await expect(
    sheet.getByText(/Comments are available after you make this task public/),
  ).toBeVisible();
  await expect(sheet.getByRole('tab', { name: 'Comments' })).toHaveCount(0);

  await sheet.getByRole('button', { name: 'Make public' }).click();
  const publishDialog = page.getByRole('dialog').last();
  await publishDialog.getByRole('button', { name: 'Make public' }).click();
  await expect(page.getByRole('tab', { name: 'Comments' })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('tab', { name: 'Todos' }).click();
  await page.getByLabel('Add a todo').fill('Only admin sees this');
  await page.getByRole('button', { name: 'Add todo' }).click();
  await expect(page.getByText('Only admin sees this', { exact: true })).toBeVisible();

  const taskUrl = new URL(page.url());
  const memberPage = await memberContext.newPage();
  await memberPage.goto(taskUrl.href);
  await memberPage.getByRole('tab', { name: 'Todos' }).click();
  await expect(memberPage.getByText('No todos yet.')).toBeVisible();
  await expect(memberPage.getByText('Only admin sees this')).toHaveCount(0);

  await memberContext.close();
});
