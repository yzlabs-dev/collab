import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';
import { signInAsUser } from '../utils/user-session';

const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('documents: upload into a folder, preview, move, reject and private personal files', async ({
  page,
  context,
  browser,
}) => {
  const stamp = Date.now();
  const projectName = `E2E documents ${stamp}`;
  const contracts = `Contracts ${stamp}`;
  const archive = `Archive ${stamp}`;
  const imageName = `pixel-${stamp}.png`;

  await signInAsBootstrapAdmin(context);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project' }).first().click();
  const createProject = page.getByRole('dialog');
  await createProject.getByLabel('Name').fill(projectName);
  await createProject.getByRole('button', { name: 'Create project' }).click();
  await page.locator('#main-content').getByRole('link', { name: projectName }).click();
  const projectUrl = page.url();

  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Documents', exact: true })).toBeVisible();

  for (const name of [contracts, archive]) {
    await page.getByRole('button', { name: 'New folder' }).click();
    const dialog = page.getByRole('dialog', { name: 'New folder' });
    await dialog.getByLabel('Folder name').fill(name);
    await dialog.getByRole('button', { name: 'Create folder' }).click();
    await expect(page.getByRole('treeitem', { name }).first()).toBeVisible();
  }

  // The selected folder scopes both the list and uploads.
  await page.getByRole('treeitem', { name: contracts }).first().click();
  await expect(page).toHaveURL(/folder=/);
  await expect(page.getByRole('heading', { name: 'This folder is empty' }).first()).toBeVisible();

  await page.locator('input[type=file]').first().setInputFiles({
    name: imageName,
    mimeType: 'image/png',
    buffer: PIXEL_PNG,
  });
  const imageButton = page.getByRole('button', { name: imageName, exact: true });
  await expect(imageButton).toBeVisible();
  await expect(page.getByText('Image', { exact: true })).toBeVisible();

  // Preview stays in the modal and uses the sandbox-safe preview endpoint.
  await imageButton.click();
  const preview = page.getByRole('dialog', { name: imageName });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole('img', { name: `Preview of ${imageName}` })).toHaveAttribute(
    'src',
    /\/preview$/,
  );
  await preview.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(preview).not.toBeVisible();

  // Move through the menu (the keyboard alternative to dragging).
  await page.getByRole('button', { name: `Actions for ${imageName}` }).click();
  await page.getByRole('menuitem', { name: 'Move to…' }).click();
  const moveDialog = page.getByRole('dialog');
  await moveDialog.getByRole('radio', { name: new RegExp(archive) }).check();
  await moveDialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText(`Document “${imageName}” moved.`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'This folder is empty' }).first()).toBeVisible();

  await page.getByRole('treeitem', { name: archive }).first().click();
  await expect(page.getByRole('button', { name: imageName, exact: true })).toBeVisible();

  // Blocked extensions never leave the browser.
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: `payload-${stamp}.exe`,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('MZ'),
    });
  await expect(page.getByRole('alert')).toContainText('blocked file type');
  await expect(
    page.getByRole('button', { name: `Actions for payload-${stamp}.exe` }),
  ).not.toBeVisible();

  // Personal documents are always private.
  await page.goto('/me/documents');
  await expect(page.getByRole('heading', { name: 'My documents' })).toBeVisible();
  await expect(page.getByText('Private to you')).toBeVisible();
  const personalName = `private-${stamp}.txt`;
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: personalName,
      mimeType: 'text/plain',
      buffer: Buffer.from('only I can read this'),
    });
  await expect(page.getByRole('button', { name: personalName, exact: true })).toBeVisible();
  await expect(page.getByText('Private', { exact: true }).first()).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  // Outsiders get the generic not-found state, never a documents screen.
  const outsiderContext = await browser.newContext();
  await signInAsUser(outsiderContext, {
    email: `e2e-docs-outsider-${stamp}@example.com`,
    name: `Docs Outsider ${stamp}`,
  });
  const outsider = await outsiderContext.newPage();
  await outsider.goto(`${projectUrl}/documents`);
  await expect(
    outsider.getByRole('heading', { name: "Not found or you don't have access" }),
  ).toBeVisible();
  await outsiderContext.close();
});
