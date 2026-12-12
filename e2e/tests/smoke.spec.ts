import { expect, test } from '@playwright/test';
import { expectNoSeriousA11yViolations } from '../utils/axe';

test('health endpoint responds and the app shell renders', async ({ page, request }) => {
  const health = await request.get('/api/v1/health');
  expect(health.ok()).toBeTruthy();
  const body = (await health.json()) as { ok: boolean; time: number };
  expect(body.ok).toBe(true);
  expect(Number.isInteger(body.time)).toBe(true);

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in to collab' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeAttached();
  await expectNoSeriousA11yViolations(page);
});
