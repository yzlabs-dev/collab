import { expect, type Page } from '@playwright/test';

/**
 * Small page objects shared by the journeys. Sign-in helpers live in
 * `utils/` because they seed D1 through wrangler rather than the page.
 */
export const signInPage = {
  async continueWithGoogle(page: Page): Promise<void> {
    await page.getByRole('link', { name: /continue with google/i }).click();
  },

  async expectError(page: Page, message: RegExp): Promise<void> {
    await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
  },
};

export const appShell = {
  async expectSignedIn(page: Page, displayName: string): Promise<void> {
    await expect(page.getByRole('button', { name: /account|profile/i })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole('navigation', { name: 'Main' })).toContainText(displayName, {
      timeout: 20_000,
    });
  },

  async expectSignedOut(page: Page): Promise<void> {
    await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
  },
};

export const projectCreate = {
  async open(page: Page): Promise<void> {
    await page.goto('/projects');
    await page.getByRole('button', { name: 'New project' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  },
};
