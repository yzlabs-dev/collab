import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';

test.describe('mobile chat navigation', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('list and conversation are separate routes with router back', async ({ page, context }) => {
    await signInAsBootstrapAdmin(context);
    await page.goto('/chat');

    const mobileNav = page.getByRole('navigation', { name: 'Mobile' });
    await expect(mobileNav).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Channels' })).toBeVisible();
    await expect(page.getByRole('log', { name: 'Messages' })).toHaveCount(0);

    await page
      .getByRole('link', { name: /general/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/chat\/[^/]+/);
    await expect(page.getByRole('log', { name: 'Messages' })).toBeVisible();
    await expect(mobileNav).toHaveCount(0);

    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page).toHaveURL(/\/chat$/);
    await expect(mobileNav).toBeVisible();
  });

  test('long-press and keyboard open the message action sheet', async ({ page, context }) => {
    await signInAsBootstrapAdmin(context);
    await page.goto('/chat');
    await page
      .getByRole('link', { name: /general/ })
      .first()
      .click();
    await expect(page.getByRole('log', { name: 'Messages' })).toBeVisible();

    const text = `Touch actions ${Date.now()}`;
    const composer = page.getByRole('combobox', { name: 'Message', exact: true });
    await composer.fill(text);
    await page.getByRole('button', { name: 'Send message' }).click();
    const row = page.locator('article', { hasText: text }).first();
    await expect(row).toBeVisible();

    await row.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      clientX: 40,
      clientY: 40,
      bubbles: true,
    });
    await page.waitForTimeout(600);
    await row.dispatchEvent('pointerup', {
      pointerType: 'touch',
      clientX: 40,
      clientY: 40,
      bubbles: true,
    });

    const sheet = page.getByRole('dialog', { name: 'Message actions' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    await row.focus();
    await row.press('Shift+F10');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Copy link' })).toBeVisible();
  });
});
