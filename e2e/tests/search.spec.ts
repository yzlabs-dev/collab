import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';

const APP_ORIGIN = 'http://localhost:8787';

test('global search: slash shortcut, dropdown keyboard navigation and grouped results', async ({
  page,
  context,
}) => {
  const stamp = Date.now();
  const token = `Searchable${stamp}`;
  const projectName = `Search project ${stamp}`;
  const firstTitle = `Alpha ${token}`;
  const secondTitle = `Beta ${token}`;

  await signInAsBootstrapAdmin(context);

  const headers = { origin: APP_ORIGIN, 'x-requested-with': 'collab' };
  const projectResponse = await page.request.post('/api/v1/projects', {
    headers,
    data: { name: projectName },
  });
  expect(projectResponse.ok()).toBeTruthy();
  const project = (await projectResponse.json()) as { id: string };

  for (const title of [firstTitle, secondTitle]) {
    const response = await page.request.post('/api/v1/notes', {
      headers,
      data: { projectId: project.id, title, bodyMd: `Body for ${title}` },
    });
    expect(response.ok()).toBeTruthy();
  }

  await page.goto('/');
  const search = page.getByRole('combobox', { name: 'Search' });
  await expect(search).toBeVisible();
  // Wait for hydration to finish attaching window listeners.
  await page.waitForLoadState('networkidle');

  // `/` focuses the top-bar search from anywhere.
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute('aria-keyshortcuts', '/');

  await search.fill(token);
  const options = page.getByRole('listbox', { name: 'Search results' }).getByRole('option');
  await expect(options).toHaveCount(2, { timeout: 10_000 });
  const firstOption = options.first();
  const secondOption = options.nth(1);

  // Arrow keys move the active option; Escape closes without clearing.
  await page.keyboard.press('ArrowDown');
  await expect(firstOption).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(secondOption).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await expect(search).toHaveValue(token);

  // Enter without an active option opens the grouped results page.
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/search\\?q=${token}`));
  await expect(page.getByRole('heading', { name: 'Search', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Notes/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Search results' })).toContainText('results for');

  const firstResult = page.getByRole('link', { name: new RegExp(firstTitle) });
  const secondResult = page.getByRole('link', { name: new RegExp(secondTitle) });
  await expect(firstResult).toBeVisible();
  await firstResult.focus();
  await page.keyboard.press('ArrowDown');
  await expect(secondResult).toBeFocused();

  // Type filter updates the URL and keeps the matching group.
  await page.getByRole('checkbox', { name: 'Task' }).uncheck();
  await expect(page).toHaveURL(/types=/);
  await expect(secondResult).toBeVisible();

  // `/` works on the results page too; ArrowDown + Enter opens a result.
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await search.fill('');
  await search.fill(token);
  await expect(options).toHaveCount(2, { timeout: 10_000 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/notes/[A-Z0-9]+`));
});
