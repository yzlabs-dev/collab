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

  // The unified tree expands folders and offers "New note here".
  await page.getByRole('treeitem', { name: alpha }).click();
  await page.getByRole('treeitem', { name: alpha }).hover();
  await page.getByRole('button', { name: `New note in ${alpha}` }).click();
  await expect(page.getByLabel('Note title')).toBeVisible();
  await page.getByLabel('Note title').fill(noteTitle);
  const body = page.getByRole('textbox', { name: 'Note body' });
  await body.click();
  await page.keyboard.type('Autosaved **Markdown** notes.');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('treeitem', { name: noteTitle }).click();
  await expect(page.getByRole('treeitem', { name: noteTitle })).toBeVisible();

  // Move the note to Beta through the required keyboard alternative menu.
  await page.getByRole('treeitem', { name: noteTitle }).hover();
  await page.getByRole('button', { name: `Actions for ${noteTitle}` }).click();
  await page.getByRole('menuitem', { name: 'Move to…' }).click();
  const moveNote = page.getByRole('dialog', { name: 'Move note' });
  await moveNote.getByRole('radio', { name: new RegExp(beta) }).check();
  await moveNote.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText(`Note “${noteTitle}” moved.`)).toBeVisible();

  await expect(page.getByRole('treeitem', { name: noteTitle })).toBeVisible();
  await page.getByRole('treeitem', { name: alpha }).click();

  // Subfolder, folder move, rename and deleting an empty folder.
  await page.getByRole('treeitem', { name: alpha }).hover();
  await page.getByRole('button', { name: `Actions for ${alpha}` }).click();
  await page.getByRole('menuitem', { name: 'New subfolder' }).click();
  const newSubfolder = page.getByRole('dialog', { name: 'New folder' });
  await newSubfolder.getByLabel('Folder name').fill(child);
  await newSubfolder.getByRole('button', { name: 'Create folder' }).click();
  await expect(page.getByRole('treeitem', { name: child })).toBeVisible();

  await page.getByRole('treeitem', { name: child }).hover();
  await page.getByRole('button', { name: `Actions for ${child}` }).click();
  await page.getByRole('menuitem', { name: 'Move to…' }).click();
  const moveFolder = page.getByRole('dialog');
  await moveFolder.getByRole('radio', { name: new RegExp(beta) }).check();
  await moveFolder.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText(`Folder “${child}” moved.`)).toBeVisible();

  await page.getByRole('treeitem', { name: beta }).hover();
  await page.getByRole('button', { name: `Actions for ${beta}` }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const rename = page.getByRole('textbox', { name: `Rename ${beta}` });
  await rename.fill(renamedBeta);
  await rename.press('Enter');
  await expect(page.getByRole('treeitem', { name: renamedBeta })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: child })).toBeVisible();

  await page.getByRole('treeitem', { name: alpha }).hover();
  await page.getByRole('button', { name: `Actions for ${alpha}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const deleteFolder = page.getByRole('dialog', { name: 'Delete folder' });
  await deleteFolder.getByRole('button', { name: 'Delete folder' }).click();
  await expect(page.getByRole('treeitem', { name: alpha })).not.toBeVisible();
  await expect(page.getByRole('treeitem', { name: renamedBeta })).toBeVisible();

  await expectNoSeriousA11yViolations(page);
});

test('notes: filter, quick switcher and drag-drop move rules', async ({ page, context }) => {
  const stamp = Date.now();
  const origin = process.env.E2E_BASE_URL ?? 'http://localhost:8787';
  const headers = { origin, 'x-requested-with': 'collab' };

  await signInAsBootstrapAdmin(context);
  const projectResponse = await context.request.post(`${origin}/api/v1/projects`, {
    headers,
    data: { name: `E2E notes nav ${stamp}` },
  });
  expect(projectResponse.status(), await projectResponse.text()).toBe(201);
  const project = (await projectResponse.json()) as { id: string };

  async function folder(name: string, parentId: string | null): Promise<{ id: string }> {
    const response = await context.request.post(`${origin}/api/v1/folders`, {
      headers,
      data: { kind: 'note', projectId: project.id, parentId, name },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()) as { id: string };
  }

  const alpha = await folder(`Alpha ${stamp}`, null);
  const beta = await folder(`Beta ${stamp}`, null);
  const child = await folder(`Child ${stamp}`, alpha.id);
  for (const [title, folderId] of [
    [`Deep note ${stamp}`, child.id],
    [`Other note ${stamp}`, beta.id],
  ] as const) {
    const response = await context.request.post(`${origin}/api/v1/notes`, {
      headers,
      data: { projectId: project.id, folderId, title, bodyMd: '' },
    });
    expect(response.status(), await response.text()).toBe(201);
  }

  await page.goto(`/projects/${project.id}/notes`);
  await page.getByRole('treeitem', { name: new RegExp(`Alpha ${stamp}`) }).click();
  await page.getByRole('treeitem', { name: new RegExp(`Child ${stamp}`) }).click();
  await expect(
    page.getByRole('treeitem', { name: new RegExp(`Deep note ${stamp}`) }),
  ).toBeVisible();

  const filter = page.getByRole('searchbox', { name: 'Filter notes' });
  await filter.fill('Deep note');
  await expect(
    page.getByRole('treeitem', { name: new RegExp(`Deep note ${stamp}`) }),
  ).toBeVisible();
  await expect(page.getByRole('treeitem', { name: new RegExp(`Other note ${stamp}`) })).toHaveCount(
    0,
  );
  await filter.press('Escape');
  await expect(filter).toHaveValue('');

  await page.keyboard.press('Control+o');
  const switcher = page.getByRole('dialog', { name: 'Quick switcher' });
  await expect(switcher).toBeVisible();
  await switcher.getByLabel('Search notes').fill('Deep note');
  await switcher.getByRole('option', { name: new RegExp(`Deep note ${stamp}`) }).click();
  await expect(page.getByLabel('Note title')).toHaveValue(`Deep note ${stamp}`);

  const deep = page.getByRole('treeitem', { name: new RegExp(`Deep note ${stamp}`) });
  const betaRow = page.getByRole('treeitem', { name: new RegExp(`Beta ${stamp}`) });
  await expect(deep).toBeVisible();
  await deep.dragTo(betaRow);
  await expect(page.getByText('Moved.')).toBeVisible();

  const alphaRow = page.getByRole('treeitem', { name: new RegExp(`Alpha ${stamp}`) });
  const childRow = page.getByRole('treeitem', { name: new RegExp(`Child ${stamp}`) });
  await alphaRow.dragTo(childRow);
  await expect(
    page.getByText('A folder cannot be moved inside one of its own subfolders.'),
  ).toBeVisible();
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

test('notes editor: slash menu inserts blocks and the bubble adds marks and links', async ({
  page,
  context,
}) => {
  const stamp = Date.now();
  const origin = process.env.E2E_BASE_URL ?? 'http://localhost:8787';
  const headers = { origin, 'x-requested-with': 'collab' };

  await signInAsBootstrapAdmin(context);
  const projectResponse = await context.request.post(`${origin}/api/v1/projects`, {
    headers,
    data: { name: `E2E editor ${stamp}` },
  });
  expect(projectResponse.status(), await projectResponse.text()).toBe(201);
  const project = (await projectResponse.json()) as { id: string };
  const noteResponse = await context.request.post(`${origin}/api/v1/notes`, {
    headers,
    data: { projectId: project.id, title: `Editor note ${stamp}`, bodyMd: 'Opening line.' },
  });
  expect(noteResponse.status(), await noteResponse.text()).toBe(201);
  const note = (await noteResponse.json()) as { id: string };

  await page.goto(`/projects/${project.id}/notes/${note.id}`);
  const body = page.getByRole('textbox', { name: 'Note body' });
  await expect(body).toBeVisible();
  await body.click();

  // `/` at the start of an empty block filters as you type.
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/head');
  const listbox = page.getByRole('listbox', { name: 'Insert block' });
  await expect(listbox).toBeVisible();
  await expect(listbox.getByRole('option')).toHaveCount(3);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Essay');
  const heading = body.locator('h2');
  await expect(heading).toHaveText('Essay');
  await expect(listbox).not.toBeVisible();

  // Selection bubble: bold, then a link.
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  const toolbar = page.getByRole('toolbar', { name: 'Text formatting' });
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole('button', { name: 'Bold' }).click();
  await expect(body.locator('h2 strong')).toHaveText('Essay');

  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole('button', { name: 'Link' }).click();
  await toolbar.getByLabel('Link URL').fill('https://example.com/essay');
  await toolbar.getByRole('button', { name: 'Apply' }).click();
  await expect(body.locator('a[href="https://example.com/essay"]')).toHaveText('Essay');

  // Markdown source toggle from the header menu, then back with Ctrl+/.
  await page.getByRole('button', { name: 'Note actions' }).click();
  await page.getByRole('menuitem', { name: 'View Markdown source' }).click();
  const source = page.getByLabel('Markdown source');
  await expect(source).toBeVisible();
  await expect(source).toHaveValue(/## .*Essay/i);
  await source.click();
  await page.keyboard.press('Control+/');
  await expect(body).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});

test('notes editor: coarse pointers get the keyboard format bar', async ({ browser }) => {
  const stamp = Date.now();
  const origin = process.env.E2E_BASE_URL ?? 'http://localhost:8787';
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await signInAsBootstrapAdmin(context);
  const headers = { origin, 'x-requested-with': 'collab' };

  const projectResponse = await context.request.post(`${origin}/api/v1/projects`, {
    headers,
    data: { name: `E2E mobile editor ${stamp}` },
  });
  expect(projectResponse.status(), await projectResponse.text()).toBe(201);
  const project = (await projectResponse.json()) as { id: string };
  const noteResponse = await context.request.post(`${origin}/api/v1/notes`, {
    headers,
    data: { projectId: project.id, title: `Mobile note ${stamp}`, bodyMd: 'Mobile body.' },
  });
  expect(noteResponse.status(), await noteResponse.text()).toBe(201);
  const note = (await noteResponse.json()) as { id: string };

  await page.goto(`/projects/${project.id}/notes/${note.id}`);
  const body = page.getByRole('textbox', { name: 'Note body' });
  await body.click();
  const bar = page.getByRole('button', { name: 'Insert block' });
  await expect(bar).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bold' })).toBeVisible();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await bar.click();
  await page.keyboard.type('head');
  await expect(page.getByRole('listbox', { name: 'Insert block' })).toBeVisible();
  await context.close();
});
