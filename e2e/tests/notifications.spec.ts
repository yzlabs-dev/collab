import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';
import { signInAsUser } from '../utils/user-session';

const ORIGIN = 'http://localhost:8787';
const CSRF_HEADERS = { origin: ORIGIN, 'x-requested-with': 'collab' };

test.describe.configure({ timeout: 60_000 });

test('notifications arrive live in two tabs and opening one marks it read', async ({
  page,
  context,
  browser,
}) => {
  const stamp = Date.now();
  const recipient = {
    email: `e2e-notifications-${stamp}@example.com`,
    name: `Notification Recipient ${stamp}`,
  };

  await signInAsBootstrapAdmin(context);
  const recipientContext = await browser.newContext();
  const recipientUser = await signInAsUser(recipientContext, recipient);

  const notificationsPage = await recipientContext.newPage();
  const firstSocket = notificationsPage.waitForEvent('websocket', (socket) =>
    socket.url().includes('/api/v1/ws'),
  );
  await notificationsPage.goto('/notifications');
  await firstSocket;
  const otherTab = await recipientContext.newPage();
  const secondSocket = otherTab.waitForEvent('websocket', (socket) =>
    socket.url().includes('/api/v1/ws'),
  );
  await otherTab.goto('/');
  await secondSocket;

  await expect(
    notificationsPage.getByRole('heading', { name: 'Notifications', level: 1 }),
  ).toBeVisible();
  await expect(otherTab.getByRole('button', { name: 'Notifications' })).toBeVisible();

  const projectResponse = await page.request.post(`${ORIGIN}/api/v1/projects`, {
    headers: CSRF_HEADERS,
    data: {
      name: `Notifications ${stamp}`,
      description: 'E2E notification journey',
      memberIds: [recipientUser.id],
    },
  });
  expect(projectResponse.status(), await projectResponse.text()).toBe(201);
  const project = (await projectResponse.json()) as { id: string };

  const taskTitle = `Notification task ${stamp}`;
  const taskResponse = await page.request.post(`${ORIGIN}/api/v1/tasks`, {
    headers: CSRF_HEADERS,
    data: {
      projectId: project.id,
      title: taskTitle,
      assigneeId: recipientUser.id,
    },
  });
  expect(taskResponse.status(), await taskResponse.text()).toBe(201);
  const task = (await taskResponse.json()) as { id: string };

  // REST list and the second tab's bell both hear about it through the socket.
  await expect(
    notificationsPage.getByRole('list', { name: 'Notifications' }).getByText(taskTitle),
  ).toBeVisible({ timeout: 20_000 });
  const bell = otherTab.getByRole('button', { name: '1 unread notification' });
  await expect(bell).toBeVisible({ timeout: 20_000 });

  await bell.click();
  const menu = otherTab.getByRole('menu');
  await expect(menu.getByText('You were assigned a task')).toBeVisible();
  await menu.getByText(taskTitle).click();

  await expect(otherTab).toHaveURL(new RegExp(`/projects/${project.id}/tasks/${task.id}$`));
  await expect(notificationsPage.getByRole('button', { name: 'Notifications' })).toBeVisible({
    timeout: 10_000,
  });

  const row = notificationsPage.getByRole('listitem').filter({ hasText: taskTitle });
  await expect(row.getByText('Read')).toBeVisible();
  await expectNoSeriousA11yViolations(notificationsPage);

  await recipientContext.close();
});

test('notification preferences round trip through the API', async ({ page, context }) => {
  await signInAsBootstrapAdmin(context);
  await page.goto('/settings/notifications');
  await expect(
    page.getByRole('heading', { name: 'Notification settings', level: 1 }),
  ).toBeVisible();

  const pushSwitch = page.getByRole('switch', { name: 'Mentions push notifications' });
  await expect(pushSwitch).toBeVisible();
  const before = await pushSwitch.isChecked();

  const [firstSave] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes('/api/v1/notification-preferences') &&
        response.request().method() === 'PUT',
    ),
    pushSwitch.click(),
  ]);
  expect(firstSave.ok()).toBeTruthy();
  await expect(page.getByText('Notification preferences saved.')).toBeVisible();

  await page.reload();
  const reloaded = page.getByRole('switch', { name: 'Mentions push notifications' });
  await expect(reloaded).toBeVisible();
  expect(await reloaded.isChecked()).toBe(!before);

  const [secondSave] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes('/api/v1/notification-preferences') &&
        response.request().method() === 'PUT',
    ),
    reloaded.click(),
  ]);
  expect(secondSave.ok()).toBeTruthy();
  await expect(page.getByText('Notification preferences saved.')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('switch', { name: 'Mentions push notifications' })).toBeChecked({
    checked: before,
  });
  await expectNoSeriousA11yViolations(page);
});
