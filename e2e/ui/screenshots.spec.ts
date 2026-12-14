import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { seedUiData, type UiSeed } from './seed';

/**
 * Captures every key screen at mobile and desktop sizes in both themes.
 * Run with `pnpm ui:shots`. This spec is deliberately excluded from the main
 * Playwright project so `pnpm e2e` and CI never pay for it.
 */

const SHOTS_DIR = fileURLToPath(new URL('../../.ui-shots/', import.meta.url));

const VIEWPORTS = {
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
} as const;

type ViewportName = keyof typeof VIEWPORTS;
type Theme = 'dark' | 'light';

interface Screen {
  name: string;
  path: (seed: UiSeed) => string;
  signedOut?: boolean;
  accent?: 'indigo' | 'blue' | 'teal' | 'green' | 'orange' | 'rose' | 'violet';
  prepare?: (page: Page) => Promise<void>;
  fullPage?: boolean;
}

const screens: Screen[] = [
  { name: 'shell-home', path: () => '/' },
  { name: 'chat-list', path: () => '/chat' },
  { name: 'chat-conversation', path: (seed) => `/chat/${seed.conversationId}` },
  {
    name: 'chat-conversation-hover',
    path: (seed) => `/chat/${seed.conversationId}`,
    prepare: async (page) => {
      await page.locator('article', { hasText: 'Exactly.' }).first().hover();
      await page.waitForTimeout(250);
    },
  },
  {
    name: 'chat-composer-mention',
    path: (seed) => `/chat/${seed.conversationId}`,
    prepare: async (page) => {
      const composer = page.getByRole('combobox', { name: 'Message', exact: true });
      await composer.click();
      await composer.pressSequentially('@Sar');
      await page.waitForTimeout(500);
    },
  },
  { name: 'notes-tree', path: (seed) => `/projects/${seed.projectId}/notes` },
  {
    name: 'notes-editor',
    path: (seed) => `/projects/${seed.projectId}/notes/${seed.noteId}`,
  },
  {
    name: 'notes-editor-slash',
    path: (seed) => `/projects/${seed.projectId}/notes/${seed.noteId}`,
    prepare: async (page) => {
      const body = page.getByRole('textbox', { name: 'Note body' });
      await body.click();
      await page.keyboard.press('Control+End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/');
      await page.waitForTimeout(400);
    },
  },
  {
    name: 'notes-editor-bubble',
    path: (seed) => `/projects/${seed.projectId}/notes/${seed.noteId}`,
    prepare: async (page) => {
      const body = page.getByRole('textbox', { name: 'Note body' });
      await body.click();
      await page.keyboard.press('Control+A');
      await page.waitForTimeout(300);
    },
  },
  {
    name: 'board',
    path: (seed) => `/projects/${seed.projectId}/board`,
    prepare: async (page) => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(300);
    },
  },
  {
    name: 'board-filter-open',
    path: (seed) => `/projects/${seed.projectId}/board`,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Filter' }).click();
    },
  },
  { name: 'project-overview', path: (seed) => `/projects/${seed.projectId}` },
  { name: 'milestones', path: (seed) => `/projects/${seed.projectId}/milestones` },
  {
    name: 'task-detail',
    path: (seed) => `/projects/${seed.projectId}/tasks/${seed.taskId}`,
  },
  { name: 'documents', path: (seed) => `/projects/${seed.projectId}/documents` },
  { name: 'project-list', path: () => '/projects' },
  { name: 'calendar-month', path: () => '/calendar' },
  { name: 'me-hub', path: () => '/me' },
  { name: 'me-work', path: () => '/me/tasks' },
  { name: 'me-todos', path: () => '/me/todos' },
  { name: 'settings-index', path: () => '/settings' },
  { name: 'settings-profile', path: () => '/settings/profile' },
  { name: 'settings-appearance', path: () => '/settings/appearance' },
  {
    name: 'board-accent-teal',
    path: (seed) => `/projects/${seed.projectId}/board`,
    accent: 'teal',
  },
  {
    name: 'board-accent-rose',
    path: (seed) => `/projects/${seed.projectId}/board`,
    accent: 'rose',
  },
  { name: 'admin-members', path: () => '/admin/members' },
  { name: 'admin-invites', path: () => '/admin/invites' },
  { name: 'notifications', path: () => '/notifications' },
  { name: 'login', path: () => '/login', signedOut: true },
  { name: 'ui-primitives', path: () => '/dev/ui', fullPage: true },
];

function selected<T extends string>(raw: string | undefined, all: readonly T[]): T[] {
  if (!raw) return [...all];
  const wanted = new Set(raw.split(',').map((value) => value.trim()));
  return all.filter((value) => wanted.has(value));
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(250);
}

async function capture(
  browser: Browser,
  seed: UiSeed,
  sessionToken: string,
  screen: Screen,
  viewportName: ViewportName,
  theme: Theme,
): Promise<string> {
  const context = await browser.newContext({
    ...VIEWPORTS[viewportName],
    reducedMotion: 'reduce',
  });
  try {
    if (!screen.signedOut) {
      // Sessions live on localhost; the seed helper already wrote them for the
      // admin, so re-use the bootstrap admin cookie without another D1 write.
      await context.addCookies([
        {
          name: 'session',
          value: sessionToken,
          domain: 'localhost',
          path: '/',
          httpOnly: true,
          secure: false,
          sameSite: 'Lax',
        },
      ]);
    }
    await context.addInitScript(
      (value) => {
        localStorage.setItem('theme', value.theme);
        localStorage.setItem('accent', value.accent);
        // Screenshots show the settled composer, not the one-time hint.
        localStorage.setItem('chat.composerHint', '1');
      },
      { theme, accent: screen.accent ?? 'indigo' },
    );

    const page = await context.newPage();
    await page.goto(screen.path(seed));
    await settle(page);
    if (screen.prepare) await screen.prepare(page);
    await settle(page);

    const file = `${SHOTS_DIR}${screen.name}-${viewportName}-${theme}.png`;
    await page.screenshot({
      path: file,
      animations: 'disabled',
      caret: 'hide',
      fullPage: screen.fullPage ?? false,
    });
    return file;
  } finally {
    await context.close();
  }
}

/** Signs in once and returns the raw session cookie for the shot contexts. */
async function adminSession(browser: Browser): Promise<string> {
  const context = await browser.newContext();
  try {
    await signInAsBootstrapAdmin(context);
    const cookie = (await context.cookies()).find((item) => item.name === 'session');
    if (!cookie) throw new Error('Bootstrap admin session cookie missing');
    return cookie.value;
  } finally {
    await context.close();
  }
}

test.describe.configure({ mode: 'serial', retries: 0 });

test('captures the before set', async ({ browser }) => {
  test.setTimeout(300_000);

  // Sign in once to mint a session, then seed through the REST API. The cookie
  // value is reused by the screenshot contexts.
  const sessionToken = await adminSession(browser);
  const seed = await seedUiData(browser);
  await mkdir(SHOTS_DIR, { recursive: true });

  const viewports = selected(process.env.UI_VIEWPORTS, Object.keys(VIEWPORTS) as ViewportName[]);
  const themes = selected(process.env.UI_THEMES, ['dark', 'light'] as const);
  const chosen = process.env.UI_SCREENS
    ? screens.filter((screen) => {
        const wanted = new Set(process.env.UI_SCREENS!.split(',').map((value) => value.trim()));
        return wanted.has(screen.name);
      })
    : screens;
  expect(chosen.length).toBeGreaterThan(0);

  const written: string[] = [];
  for (const viewport of viewports) {
    for (const theme of themes) {
      for (const screen of chosen) {
        written.push(await capture(browser, seed, sessionToken, screen, viewport, theme));
      }
    }
  }

  console.log(`Wrote ${written.length} screenshots to ${SHOTS_DIR}`);
  for (const file of written) console.log(`  ${file.replace(SHOTS_DIR, '')}`);
});
