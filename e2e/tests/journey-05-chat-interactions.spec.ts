import { expect, test, type Page } from '@playwright/test';
import { CSRF_HEADERS, E2E_ORIGIN } from '../support/api';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { signInAsUser } from '../utils/user-session';

async function sendMessage(page: Page, text: string): Promise<void> {
  const composer = page.getByRole('combobox', { name: 'Message', exact: true });
  await composer.fill(text);
  await composer.press('Enter');
}

test('E2E-05: two browsers chat — send, edit, react, type, read, poll vote', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const first = `E2E chat ${stamp}`;
  const edited = `E2E chat edited ${stamp}`;
  const reply = `E2E reply ${stamp}`;
  const pollQuestion = `Lunch ${stamp}?`;

  const member = { email: `e2e-chat-two-${stamp}@example.com`, name: `Chat Two ${stamp}` };
  const memberContext = await browser.newContext();
  const memberUser = await signInAsUser(memberContext, member);
  const memberPage = await memberContext.newPage();

  await signInAsBootstrapAdmin(context);
  const dmResponse = await context.request.post(`${E2E_ORIGIN}/api/v1/dms`, {
    headers: CSRF_HEADERS,
    data: { userId: memberUser.id },
  });
  expect([200, 201]).toContain(dmResponse.status());
  const dmText = await dmResponse.text();
  const dm = JSON.parse(dmText) as { id: string };

  await page.goto(`/chat/${dm.id}`);
  await memberPage.goto(`/chat/${dm.id}`);
  const adminLog = page.getByRole('log', { name: 'Messages' });
  const memberLog = memberPage.getByRole('log', { name: 'Messages' });
  await expect(adminLog).toContainText('No messages yet');

  // Send and receive.
  await sendMessage(page, first);
  await expect(adminLog).toContainText(first);
  await expect(memberLog).toContainText(first, { timeout: 20_000 });

  // Typing indicator (member is composing).
  const composer = memberPage.getByRole('combobox', { name: 'Message', exact: true });
  await composer.fill(reply);
  await expect(page.getByTestId('typing-indicator')).toContainText(member.name, {
    timeout: 15_000,
  });
  await composer.press('Enter');
  await expect(adminLog).toContainText(reply, { timeout: 20_000 });

  // Edit the first message; the member sees the new body.
  const firstMessage = adminLog.getByRole('article').filter({ hasText: first }).first();
  await firstMessage.hover();
  await firstMessage.getByRole('button', { name: 'Edit message' }).click();
  // Once editing starts the article no longer contains the old text, so the
  // editor is addressed from the page instead of the message locator.
  const editor = page.getByRole('textbox', { name: 'Edit message' });
  await editor.fill(edited);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(memberLog).toContainText(edited, { timeout: 20_000 });
  await expect(memberLog).not.toContainText(first);

  // Reaction broadcast.
  const editedMessage = adminLog.getByRole('article').filter({ hasText: edited }).first();
  await editedMessage.hover();
  await editedMessage.getByRole('button', { name: 'Add reaction' }).click();
  await page.getByRole('group', { name: 'Common reactions' }).getByRole('button').first().click();
  await expect(
    memberLog.getByRole('button', { name: /reaction, 1 person\. Toggle/ }).first(),
  ).toBeVisible({ timeout: 20_000 });

  // Read receipt: the member's view advances the pointer in the DM.
  await expect(memberPage.getByTestId('seen-by')).toBeVisible({ timeout: 20_000 });

  // Poll through the slash command and vote from the other side.
  await sendMessage(page, `/poll "${pollQuestion}" "Pizza" "Sushi"`);
  const poll = memberLog.getByRole('article').filter({ hasText: pollQuestion });
  await expect(poll).toBeVisible({ timeout: 20_000 });
  await poll.getByRole('radio', { name: 'Pizza' }).check();
  await expect(memberLog.getByRole('progressbar', { name: /Pizza: 1 of 1 votes/ })).toBeVisible({
    timeout: 20_000,
  });

  await memberContext.close();
});
