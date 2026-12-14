import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';
import { signInAsUser } from '../utils/user-session';

test('chat: sends a message in #general and reads it back after reload', async ({
  page,
  context,
}) => {
  const stamp = Date.now();
  const text = `E2E chat message ${stamp}`;

  await signInAsBootstrapAdmin(context);
  await page.goto('/chat');
  await expect(page.getByRole('heading', { name: 'Direct messages' })).toBeVisible();
  await page
    .getByRole('region', { name: 'Channels' })
    .getByRole('link', { name: /general/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/chat\/[^/]+/);

  const composer = page.getByRole('combobox', { name: 'Message', exact: true });
  await composer.fill(text);
  await composer.press('Enter');
  await expect(page.getByRole('log', { name: 'Messages' })).toContainText(text);

  await page.reload();
  await expect(page.getByRole('log', { name: 'Messages' })).toContainText(text);
  await expectNoSeriousA11yViolations(page);
});

test('chat: composer menu inserts commands and Escape keeps the text', async ({
  page,
  context,
}) => {
  await signInAsBootstrapAdmin(context);
  await page.goto('/chat');
  await page
    .getByRole('region', { name: 'Channels' })
    .getByRole('link', { name: /general/ })
    .first()
    .click();

  const composer = page.getByRole('combobox', { name: 'Message', exact: true });
  await composer.click();
  await page.getByRole('button', { name: 'Add attachment or command' }).click();
  await page.getByRole('menuitem', { name: 'Poll' }).click();
  await expect(composer).toHaveValue('/poll "Question" "Option A" "Option B"');
  await expect(composer).toBeFocused();

  await composer.fill('/ta');
  const palette = page.getByRole('listbox', { name: 'Slash commands' });
  await expect(palette).toBeVisible();
  await composer.press('Escape');
  await expect(palette).toBeHidden();
  await expect(composer).toHaveValue('/ta');

  await composer.fill('@Sar');
  const mentions = page.getByRole('listbox', { name: 'Mention suggestions' });
  await expect(mentions).toBeVisible();
  await composer.press('Escape');
  await expect(mentions).toBeHidden();
  await expect(composer).toHaveValue('@Sar');
  await expectNoSeriousA11yViolations(page);
});

test('chat: shares a private document into a DM and the recipient can download it', async ({
  page,
  context,
  browser,
}) => {
  const stamp = Date.now();
  const recipient = {
    email: `e2e-chat-dm-${stamp}@example.com`,
    name: `Chat Recipient ${stamp}`,
  };
  const documentName = `roadmap-${stamp}.txt`;
  const messageText = `Here is the roadmap ${stamp}`;

  await signInAsBootstrapAdmin(context);
  await page.goto('/me/documents');
  await page.locator('input[type=file]').setInputFiles({
    name: documentName,
    mimeType: 'text/plain',
    buffer: Buffer.from('private roadmap contents'),
  });
  await expect(page.getByRole('button', { name: documentName, exact: true })).toBeVisible();

  const recipientContext = await browser.newContext();
  await signInAsUser(recipientContext, recipient);

  await page.goto('/chat');
  await page.getByRole('button', { name: 'New DM' }).click();
  const dmDialog = page.getByRole('dialog', { name: 'New direct message' });
  const beforeDm = page.url();
  await dmDialog.getByRole('button', { name: new RegExp(recipient.name) }).click();
  // Desktop /chat auto-opens a channel, so wait for the dialog to close and the
  // URL to move before capturing the new DM link.
  await expect(dmDialog).toBeHidden();
  await expect(page).not.toHaveURL(beforeDm);
  const dmUrl = page.url();

  // Keep the recipient's browser open so the message and attachment arrive live.
  const recipientPage = await recipientContext.newPage();
  await recipientPage.goto(dmUrl);
  const recipientLog = recipientPage.getByRole('log', { name: 'Messages' });
  await expect(recipientLog).toContainText('No messages yet');

  await page.getByRole('button', { name: 'Add attachment or command' }).click();
  await page.getByRole('menuitem', { name: 'Share document' }).click();
  const shareDialog = page.getByRole('dialog', { name: 'Share a document' });
  await shareDialog.getByRole('button', { name: `Share ${documentName}` }).click();
  await shareDialog.getByRole('button', { name: 'Close dialog' }).click();

  await page.getByRole('combobox', { name: 'Message', exact: true }).fill(messageText);
  await page.getByRole('button', { name: 'Send message' }).click();
  const log = page.getByRole('log', { name: 'Messages' });
  await expect(log).toContainText(messageText);
  await expect(log).toContainText(documentName);
  await expectNoSeriousA11yViolations(page);

  await expect(recipientLog).toContainText(messageText);
  await expect(recipientLog).toContainText(documentName);
  const download = recipientPage.getByRole('link', {
    name: new RegExp(`Download ${documentName}`),
  });
  const href = await download.getAttribute('href');
  expect(href).toBeTruthy();
  const response = await recipientPage.request.get(href!);
  expect(response.ok()).toBe(true);
  expect(await response.text()).toContain('private roadmap contents');

  await recipientContext.close();
});

test('chat: mentions a project member through the @ combobox', async ({
  page,
  context,
  browser,
}) => {
  const stamp = Date.now();
  const projectName = `E2E mentions ${stamp}`;
  const member = { email: `e2e-mention-${stamp}@example.com`, name: `Mention Member ${stamp}` };

  const memberContext = await browser.newContext();
  await signInAsUser(memberContext, member);

  await signInAsBootstrapAdmin(context);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByLabel('Name').fill(projectName);
  await createDialog.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('link', { name: projectName }).first().click();

  await page.getByRole('button', { name: 'Manage members' }).click();
  const manage = page.getByRole('dialog');
  await manage.getByLabel('Find people').fill(member.name);
  await manage.getByRole('button', { name: `Add ${member.name} to the project` }).click();
  await manage.getByRole('button', { name: 'Done' }).click();

  await page
    .getByRole('navigation', { name: 'Project sections' })
    .getByRole('link', { name: 'Chat', exact: true })
    .click();
  await page
    .getByRole('navigation', { name: 'Channels' })
    .getByRole('link', { name: /general/ })
    .first()
    .click();

  const composer = page.getByRole('combobox', { name: 'Message', exact: true });
  await composer.click();
  await composer.type(`@${stamp}`);
  const option = page.getByRole('option', { name: `@${member.name}` });
  await expect(option).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /mention suggestion/ })).toBeVisible();
  await composer.press('ArrowDown');
  await composer.press('ArrowUp');
  await composer.press('Enter');
  await expect(composer).toHaveValue(/<@user:[0-9A-Z]{26}> /);
  await composer.press('Enter');

  const log = page.getByRole('log', { name: 'Messages' });
  await expect(log).toContainText(`@${member.name}`);
  await expectNoSeriousA11yViolations(page);

  await page.reload();
  await expect(page.getByRole('log', { name: 'Messages' })).toContainText(`@${member.name}`);

  await memberContext.close();
});

test('chat: creates a task side chat, chats, archives and deletes it', async ({
  page,
  context,
}) => {
  const stamp = Date.now();
  const projectName = `E2E side chat ${stamp}`;
  const taskTitle = `Side chat task ${stamp}`;
  const messageText = `Side chat message ${stamp}`;

  await signInAsBootstrapAdmin(context);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByLabel('Name').fill(projectName);
  await createDialog.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('link', { name: projectName }).first().click();

  await page.getByRole('link', { name: 'Board', exact: true }).click();
  await page.getByRole('button', { name: 'Show quick add for To do' }).click();
  await page.getByLabel('Add to To do').fill(taskTitle);
  await page.getByRole('button', { name: 'Add task to To do' }).click();
  await page.getByRole('link', { name: taskTitle }).click();

  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(page.getByText('No side chats yet.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'New side chat' }).click();
  await expect(page).toHaveURL(/\/chat\/[^/]+/);
  const chatUrl = page.url();

  const composer = page.getByRole('combobox', { name: 'Message', exact: true });
  await composer.fill(messageText);
  await composer.press('Enter');
  await expect(page.getByRole('log', { name: 'Messages' })).toContainText(messageText);
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('button', { name: `Actions for ${taskTitle}` }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: `Actions for ${taskTitle}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const deleteDialog = page.getByRole('dialog', { name: 'Delete side chat?' });
  await expect(deleteDialog).toContainText('removed from view');
  await deleteDialog.getByRole('button', { name: 'Delete side chat' }).click();

  await expect(page).toHaveURL(/\/chat$/);
  await page.goto(chatUrl);
  await expect(page.getByRole('heading', { name: 'Channel not found' })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});

test('chat: creates a task through the / command palette', async ({ page, context }) => {
  const stamp = Date.now();
  const projectName = `E2E slash commands ${stamp}`;
  const taskTitle = `Slash task ${stamp}`;

  await signInAsBootstrapAdmin(context);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByLabel('Name').fill(projectName);
  await createDialog.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('link', { name: projectName }).first().click();
  await expect(page.getByRole('heading', { name: projectName })).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Project sections' })
    .getByRole('link', { name: 'Chat', exact: true })
    .click();
  await page
    .getByRole('navigation', { name: 'Channels' })
    .getByRole('link', { name: /general/ })
    .first()
    .click();

  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(250);
  const composer = page.getByRole('combobox', { name: 'Message', exact: true });
  await composer.fill('/');
  const palette = page.getByRole('listbox', { name: 'Slash commands' });
  await expect(palette).toBeVisible();
  const taskOption = palette.getByRole('option', { name: /task/ });
  await expect(taskOption).toContainText('/task <title>');
  await taskOption.click();
  await expect(composer).toHaveValue('/task ');
  await expect(page.getByText('Create a task in the project', { exact: false })).toBeVisible();

  await composer.pressSequentially(`${taskTitle} p:high`);
  await expect(page.getByText(`high priority task “${taskTitle}”`)).toBeVisible();
  await composer.press('Enter');

  const log = page.getByRole('log', { name: 'Messages' });
  await expect(log).toContainText('created');
  await expect(log.getByRole('link', { name: new RegExp(taskTitle) })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});
