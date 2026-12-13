import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';
import { signInAsUser } from '../utils/user-session';

test('personal task and todo stay private to their owner', async ({ page, context, browser }) => {
  const stamp = Date.now();
  const taskTitle = `Personal task ${stamp}`;
  const todoText = `Personal todo ${stamp}`;
  const outsider = { email: `e2e-private-${stamp}@example.com`, name: `Private Outsider ${stamp}` };

  await signInAsBootstrapAdmin(context);
  await page.goto('/me/tasks');
  await page.getByLabel('Personal task title').fill(taskTitle);
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.getByRole('link', { name: taskTitle }).click();

  await expect(page.getByText('Private', { exact: true }).first()).toBeVisible();
  await page.getByLabel('Add a todo').fill(todoText);
  await page.getByRole('button', { name: 'Add todo' }).click();
  await expect(page.getByText(todoText, { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: `Mark ${todoText} as done` }).check();
  await expect(page.getByRole('checkbox', { name: `Mark ${todoText} as not done` })).toBeChecked();
  await expectNoSeriousA11yViolations(page);

  const taskUrl = new URL(page.url());
  const outsiderContext = await browser.newContext();
  await signInAsUser(outsiderContext, outsider);
  const outsiderPage = await outsiderContext.newPage();
  await outsiderPage.goto(taskUrl.href);
  await expect(
    outsiderPage.getByRole('heading', { name: "Not found or you don't have access" }),
  ).toBeVisible();

  // Private items never surface through mention resolution or global search.
  const origin = process.env.E2E_BASE_URL ?? 'http://localhost:8787';
  const channelsResponse = await context.request.get(`${origin}/api/v1/channels`);
  const channels = (await channelsResponse.json()) as Array<{ id: string; name: string | null }>;
  const general = channels.find((channel) => channel.name === 'general');
  expect(general).toBeTruthy();
  const mentionSearch = await outsiderContext.request.get(
    `${origin}/api/v1/mentions/search?channelId=${general!.id}&q=${encodeURIComponent(taskTitle)}`,
  );
  // Not a member of the workspace channel: hidden as 404, never a leak.
  expect(mentionSearch.status()).toBe(404);
  expect(await mentionSearch.text()).not.toContain(taskTitle);

  const globalSearch = await outsiderContext.request.get(
    `${origin}/api/v1/search?q=${encodeURIComponent(taskTitle)}`,
  );
  expect(globalSearch.status(), await globalSearch.text()).toBe(200);
  const searchBody = (await globalSearch.json()) as { total: number; groups: unknown[] };
  expect(searchBody.total).toBe(0);

  await outsiderContext.close();

  await page.getByRole('link', { name: 'Back to my tasks' }).click();
  await page.goto('/me/todos');
  await expect(page.getByText(todoText, { exact: true })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});
