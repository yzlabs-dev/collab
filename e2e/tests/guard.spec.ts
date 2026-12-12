import { expect, test } from '@playwright/test';

test('an unauthenticated app route redirects to login and preserves the path', async ({ page }) => {
  await page.goto('/projects');

  await expect(page).toHaveURL(/\/login\?next=%2Fprojects$/);
  await expect(page.getByRole('heading', { name: 'Sign in to collab' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveAttribute(
    'href',
    '/api/v1/auth/google/start?next=%2Fprojects',
  );
});

test('login errors are announced in a live region', async ({ page }) => {
  await page.goto('/login?error=no_access');
  await expect(page.getByRole('alert')).toContainText(
    "This account doesn't have access. Ask an admin for an invite.",
  );
});
