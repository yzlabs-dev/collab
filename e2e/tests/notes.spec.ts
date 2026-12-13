import { expect, test } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';

test('notes: folders, editor autosave and moving notes', async ({ page, context }) => {
  const stamp = Date.now();
  const projectName = `E2E notes ${stamp}`;
  const alpha = `Alpha ${stamp}`;
  const beta = `Beta ${stamp}`;
  const child = `Child ${stamp}`;
  const renamedBeta = `Beta renamed ${stamp}`;
  const noteTitle = `Planning ${stamp}`;

  await signInAsBootstrapAdmin(context);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New project' }).first().click();
  const createProject = page.getByRole('dialog');
  await createProject.getByLabel('Name').fill(projectName);
  await createProject.getByRole('button', { name: 'Create project' }).click();
  await page.locator('#main-content').getByRole('link', { name: projectName }).click();

  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Notes', exact: true })).toBeVisible();

  for (const name of [alpha, beta]) {
    await page.getByRole('button', { name: 'New folder' }).click();
    const dialog = page.getByRole('dialog', { name: 'New folder' });
    await dialog.getByLabel('Folder name').fill(name);
    await dialog.getByRole('button', { name: 'Create folder' }).click();
    await expect(page.getByRole('treeitem', { name })).toBeVisible();
  }

  // Navigating the tree updates ?folder and scopes the list.
  await page.getByRole('treeitem', { name: alpha }).click();
  await expect(page).toHaveURL(/folder=/);
  await expect(page.getByRole('heading', { name: 'This folder is empty' })).toBeVisible();

  await page.getByRole('button', { name: 'New note' }).first().click();
  await expect(page.getByLabel('Note title')).toBeVisible();
  await page.getByLabel('Note title').fill(noteTitle);
  const body = page.getByRole('textbox', { name: 'Note body' });
  await body.click();
  await page.keyboard.type('Autosaved **Markdown** notes.');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('link', { name: 'Back to notes' }).click();
  await expect(page.getByRole('link', { name: noteTitle })).toBeVisible();

  // Move the note to Beta through the required keyboard alternative menu.
  await page.getByRole('button', { name: `Actions for ${noteTitle}` }).click();
  await page.getByRole('menuitem', { name: 'Move to…' }).click();
  const moveNote = page.getByRole('dialog', { name: 'Move note' });
  await moveNote.getByRole('radio', { name: new RegExp(beta) }).check();
  await moveNote.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText(`Note “${noteTitle}” moved.`)).toBeVisible();

  await page.getByRole('treeitem', { name: beta }).click();
  await expect(page.getByRole('link', { name: noteTitle })).toBeVisible();
  await page.getByRole('treeitem', { name: alpha }).click();
  await expect(page.getByRole('heading', { name: 'This folder is empty' })).toBeVisible();

  // Subfolder, folder move, rename and deleting an empty folder.
  await page.getByRole('button', { name: `Actions for ${alpha}` }).click();
  await page.getByRole('menuitem', { name: 'New subfolder' }).click();
  const newSubfolder = page.getByRole('dialog', { name: 'New folder' });
  await newSubfolder.getByLabel('Folder name').fill(child);
  await newSubfolder.getByRole('button', { name: 'Create folder' }).click();
  await expect(page.getByRole('treeitem', { name: child })).toBeVisible();

  await page.getByRole('button', { name: `Actions for ${child}` }).click();
  await page.getByRole('menuitem', { name: 'Move to…' }).click();
  const moveFolder = page.getByRole('dialog');
  await moveFolder.getByRole('radio', { name: new RegExp(beta) }).check();
  await moveFolder.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText(`Folder “${child}” moved.`)).toBeVisible();

  await page.getByRole('button', { name: `Actions for ${beta}` }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename folder' });
  await rename.getByLabel('Folder name').fill(renamedBeta);
  await rename.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('treeitem', { name: renamedBeta })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: child })).toBeVisible();

  await page.getByRole('button', { name: `Actions for ${alpha}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const deleteFolder = page.getByRole('dialog', { name: 'Delete folder' });
  await deleteFolder.getByRole('button', { name: 'Delete folder' }).click();
  await expect(page.getByRole('treeitem', { name: alpha })).not.toBeVisible();
  await expect(page.getByRole('treeitem', { name: renamedBeta })).toBeVisible();

  await expectNoSeriousA11yViolations(page);
});

test('E2E-09: two sessions editing the same note surface the conflict banner', async ({
  page,
  context,
  browser,
}) => {
  const stamp = Date.now();
  const projectName = `E2E conflict ${stamp}`;
  const noteTitle = `Conflict note ${stamp}`;
  const origin = process.env.E2E_BASE_URL ?? 'http://localhost:8787';
  const headers = { origin, 'x-requested-with': 'collab' };

  await signInAsBootstrapAdmin(context);
  const projectResponse = await context.request.post(`${origin}/api/v1/projects`, {
    headers,
    data: { name: projectName },
  });
  expect(projectResponse.status(), await projectResponse.text()).toBe(201);
  const project = (await projectResponse.json()) as { id: string };

  const noteResponse = await context.request.post(`${origin}/api/v1/notes`, {
    headers,
    data: { projectId: project.id, title: noteTitle, bodyMd: 'Original body.' },
  });
  expect(noteResponse.status(), await noteResponse.text()).toBe(201);
  const note = (await noteResponse.json()) as { id: string };

  const secondContext = await browser.newContext();
  await signInAsBootstrapAdmin(secondContext);
  const secondPage = await secondContext.newPage();
  const notePath = `/projects/${project.id}/notes/${note.id}`;

  await page.goto(notePath);
  await expect(page.getByLabel('Note title')).toHaveValue(noteTitle);
  await secondPage.goto(notePath);
  await expect(secondPage.getByLabel('Note title')).toHaveValue(noteTitle);

  // Another session (simulated through the API) moves the note past the
  // version the open editor holds.
  const current = await context.request.get(`${origin}/api/v1/notes/${note.id}`);
  expect(current.status(), await current.text()).toBe(200);
  const currentNote = (await current.json()) as { version: number };
  const bump = await context.request.patch(`${origin}/api/v1/notes/${note.id}`, {
    headers,
    data: { version: currentNote.version, bodyMd: 'Concurrent edit from elsewhere.' },
  });
  expect(bump.status(), await bump.text()).toBe(200);

  await secondPage.getByRole('textbox', { name: 'Note body' }).click();
  await secondPage.keyboard.type(' Second session edit.');
  const banner = secondPage
    .getByRole('alert')
    .filter({ hasText: 'Someone else edited this note.' });
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await expect(banner.getByRole('button', { name: 'Overwrite' })).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Reload their version' })).toBeVisible();

  await secondContext.close();
});
