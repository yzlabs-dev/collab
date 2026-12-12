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
    .getByRole('region', { name: 'Workspace channels' })
    .getByRole('link', { name: /general/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/chat\/[^/]+/);

  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await composer.fill(text);
  await composer.press('Enter');
  await expect(page.getByRole('log', { name: 'Messages' })).toContainText(text);

  await page.reload();
  await expect(page.getByRole('log', { name: 'Messages' })).toContainText(text);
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
  await dmDialog.getByRole('button', { name: new RegExp(recipient.name) }).click();
  await expect(page).toHaveURL(/\/chat\/[^/]+/);
  const dmUrl = page.url();

  // Keep the recipient's browser open so the message and attachment arrive live.
  const recipientPage = await recipientContext.newPage();
  await recipientPage.goto(dmUrl);
  const recipientLog = recipientPage.getByRole('log', { name: 'Messages' });
  await expect(recipientLog).toContainText('No messages yet');

  await page.getByRole('button', { name: 'Share document' }).click();
  const shareDialog = page.getByRole('dialog', { name: 'Share a document' });
  await shareDialog.getByRole('button', { name: `Share ${documentName}` }).click();
  await shareDialog.getByRole('button', { name: 'Close dialog' }).click();

  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(messageText);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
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
