import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';

test.describe('desktop shell', () => {
  test.beforeEach(async ({ context }) => {
    await signInAsBootstrapAdmin(context);
  });

  test('sidebar collapses by click, persists, and shows icon tooltips on focus', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();

    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('shell.sidebar'))).toBe('collapsed');

    await page.reload();
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();

    await page.getByRole('link', { name: 'Chat', exact: true }).focus();
    await expect(page.getByRole('tooltip', { name: 'Chat' })).toBeVisible();

    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('shell.sidebar'))).toBe('expanded');
  });

  test('sidebar defaults to the icon rail between 1024 and 1279px', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  });

  test('account menu switches the theme and links the settings routes', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await expect(page.getByRole('menuitem', { name: 'Profile' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Devices' })).toBeVisible();
    await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    await page.getByRole('menuitemradio', { name: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });
});

test.describe('mobile shell', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });

  test.beforeEach(async ({ context }) => {
    await signInAsBootstrapAdmin(context);
  });

  test('five-item bottom nav fits 360px and the search sheet opens and closes', async ({
    page,
  }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Mobile' });
    await expect(nav.getByRole('link')).toHaveCount(5);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);

    await page.getByRole('button', { name: 'Search' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Search' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});
