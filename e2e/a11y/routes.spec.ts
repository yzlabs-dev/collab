import { expect, test, type Page } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { expectNoSeriousA11yViolations } from '../utils/axe';

/**
 * WCAG 2.2 AA sweep: every top-level route in both themes, plus key dialogs.
 * New routes must join `staticRoutes` or the project-derived list below.
 */
const ORIGIN = 'http://localhost:8787';
const CSRF = { origin: ORIGIN, 'x-requested-with': 'collab', 'content-type': 'application/json' };

interface Seed {
  projectId: string;
  projectTaskId: string;
  projectNoteId: string;
  channelId: string;
  personalTaskId: string;
  personalNoteId: string;
  cookie: string;
}

let seed: Seed;

test.describe.configure({ timeout: 120_000 });
async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`${ORIGIN}/api/v1${path}`, {
    ...init,
    headers: { ...CSRF, cookie: seed.cookie, ...(init.headers ?? {}) },
  });
  return response;
}

async function idOf(response: Response): Promise<string> {
  expect(response.status, await response.clone().text()).toBeLessThan(300);
  return ((await response.json()) as { id: string }).id;
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  await signInAsBootstrapAdmin(context);
  const cookies = await context.cookies();
  const cookie = cookies.find((item) => item.name === 'session')?.value ?? '';
  seed = {
    projectId: '',
    projectTaskId: '',
    projectNoteId: '',
    channelId: '',
    personalTaskId: '',
    personalNoteId: '',
    cookie: `session=${cookie}`,
  };

  const stamp = Date.now();
  seed.projectId = await idOf(
    await api('/projects', {
      method: 'POST',
      body: JSON.stringify({ name: `A11y project ${stamp}`, description: '', memberIds: [] }),
    }),
  );
  seed.projectTaskId = await idOf(
    await api('/tasks', {
      method: 'POST',
      body: JSON.stringify({ projectId: seed.projectId, title: `A11y task ${stamp}` }),
    }),
  );
  seed.projectNoteId = await idOf(
    await api('/notes', {
      method: 'POST',
      body: JSON.stringify({
        scope: 'project',
        projectId: seed.projectId,
        title: `A11y note ${stamp}`,
      }),
    }),
  );
  const channels = (await (await api(`/channels?projectId=${seed.projectId}`)).json()) as {
    id: string;
    kind: string;
  }[];
  seed.channelId = channels.find((channel) => channel.kind === 'project')?.id ?? '';
  seed.personalTaskId = await idOf(
    await api('/tasks', {
      method: 'POST',
      body: JSON.stringify({ title: `A11y personal ${stamp}`, status: 'todo' }),
    }),
  );
  seed.personalNoteId = await idOf(
    await api('/notes', {
      method: 'POST',
      body: JSON.stringify({ scope: 'personal', title: `A11y personal note ${stamp}` }),
    }),
  );
  await context.close();
});

test.beforeEach(async ({ context }) => {
  // Reuse the session seeded once: spawning wrangler per test contends for the
  // local D1 lock and can stall the webServer.
  await context.addCookies([
    {
      name: 'session',
      value: seed.cookie.replace(/^session=/, ''),
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
});

function staticRoutes(): string[] {
  return [
    '/',
    '/me',
    '/me/tasks',
    '/me/todos',
    '/me/notes',
    '/me/documents',
    '/me/reminders',
    '/projects',
    '/chat',
    '/calendar',
    '/search',
    '/notifications',
    '/settings',
    '/settings/profile',
    '/settings/appearance',
    '/settings/chat',
    '/settings/devices',
    '/settings/notifications',
    '/admin/members',
    '/admin/invites',
  ];
}

function seededRoutes(): string[] {
  return [
    `/projects/${seed.projectId}`,
    `/projects/${seed.projectId}/board`,
    `/projects/${seed.projectId}/milestones`,
    `/projects/${seed.projectId}/notes`,
    `/projects/${seed.projectId}/documents`,
    `/projects/${seed.projectId}/chat`,
    `/projects/${seed.projectId}/calendar`,
    `/projects/${seed.projectId}/activity`,
    `/projects/${seed.projectId}/notes/${seed.projectNoteId}`,
    `/projects/${seed.projectId}/tasks/${seed.projectTaskId}`,
    `/chat/${seed.channelId}`,
    `/me/notes/${seed.personalNoteId}`,
    `/me/tasks/${seed.personalTaskId}`,
  ];
}

async function audit(page: Page): Promise<void> {
  await expectNoSeriousA11yViolations(page);
}

/** `A11Y_THEME=dark|light` runs one theme; the default audits both. */
function themesToAudit(): Array<'dark' | 'light'> {
  const requested = process.env.A11Y_THEME;
  return requested === 'dark' || requested === 'light' ? [requested] : ['dark', 'light'];
}

for (const theme of themesToAudit()) {
  test(`axe: routes in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    for (const route of [...staticRoutes(), ...seededRoutes()]) {
      await test.step(`${theme} ${route}`, async () => {
        await page.goto(route);
        await page.locator('main').waitFor();
        // WebSocket pages never become "networkidle"; give hydration/data one beat.
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        await audit(page);
      });
    }
  });
}

test('axe: public routes', async ({ page }) => {
  for (const theme of themesToAudit()) {
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    for (const route of ['/login', '/invite/not-a-real-token', '/privacy']) {
      await test.step(`${theme} ${route}`, async () => {
        await page.goto(route);
        await page.locator('main').waitFor();
        await audit(page);
      });
    }
  }
});

test('axe: project create dialog and task sheet in both themes', async ({ page }) => {
  for (const theme of themesToAudit()) {
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await test.step(theme, async () => {
      await page.goto('/projects');
      await page.getByRole('button', { name: 'New project' }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await audit(page);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('button', { name: 'New project' }).first()).toBeFocused();

      await page.goto(`/projects/${seed.projectId}/board`);
      const card = page.locator(`[data-task-id="${seed.projectTaskId}"]`);
      await card.getByRole('link', { name: /A11y task/ }).click();
      await expect(page.getByRole('dialog', { name: 'Task details' })).toBeVisible();
      await audit(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Task details' })).toBeHidden();
    });
  }
});

test('keyboard: skip link reaches main content', async ({ page }) => {
  await page.goto('/');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await skip.waitFor();
  await page.locator('main').waitFor();
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

test('keyboard: board moves are operable without a pointer', async ({ page }) => {
  await page.goto(`/projects/${seed.projectId}/board`);
  const card = page.locator(`[data-task-id="${seed.projectTaskId}"]`);
  await card.getByRole('button', { name: /Move to/ }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('reflow: 400% zoom keeps key pages inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const route of [
    '/',
    '/me',
    '/settings',
    '/projects',
    '/projects/' + seed.projectId,
    '/me/reminders',
  ]) {
    await test.step(route, async () => {
      await page.goto(route);
      await page.locator('main').waitFor();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${route} overflows horizontally`).toBeLessThanOrEqual(1);
    });
  }
});

test('touch targets: primary controls are at least 44px tall on mobile', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await context.addCookies([
    {
      name: 'session',
      value: seed.cookie.replace(/^session=/, ''),
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
  const page = await context.newPage();
  for (const route of ['/me/reminders', '/settings', '/projects', '/notifications']) {
    await test.step(route, async () => {
      await page.goto(route);
      await page.locator('main').waitFor();
      const short = await page.evaluate(() =>
        [...document.querySelectorAll('main button, main [role="button"]')]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            // UI_DESIGN_SYSTEM §4.2: 44px for primary controls, 40px for
            // icon-only buttons on coarse pointers.
            const minimum = element.getAttribute('aria-label') ? 40 : 44;
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              style.visibility !== 'hidden' &&
              rect.height < minimum
            );
          })
          .map((element) =>
            (element.textContent || element.getAttribute('aria-label') || '').trim(),
          )
          .slice(0, 10),
      );
      expect(short, `${route} has short controls`).toEqual([]);
    });
  }
  await context.close();
});

test('reduced motion disables non-essential transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/projects');
  await page.locator('main').waitFor();
  const durations = await page.evaluate(() =>
    [...document.querySelectorAll('main button')].slice(0, 5).map((element) => {
      const value = getComputedStyle(element).transitionDuration;
      return value.split(',').map((part) => Number.parseFloat(part));
    }),
  );
  for (const list of durations) {
    expect(Math.max(...list)).toBeLessThan(0.05);
  }
});

test('forced colors keeps a visible focus indicator', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/');
  await page.locator('main').waitFor();
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
  await page.getByRole('link', { name: 'Skip to content' }).focus();
  const outline = await page.evaluate(() => {
    const element = document.activeElement as HTMLElement;
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  expect(outline.style).not.toBe('none');
  expect(Number.parseFloat(outline.width)).toBeGreaterThanOrEqual(2);
});
