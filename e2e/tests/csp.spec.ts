import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    __cspViolations?: Array<{ directive: string; blockedURI: string }>;
  }
}

const buildDir = path.resolve(process.cwd(), '..', 'apps', 'web', 'build');

function scriptDirective(csp: string): string {
  return /script-src [^;]*/.exec(csp)?.[0] ?? '';
}

function inlineScriptContents(html: string): string[] {
  const contents: string[] = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/(?:^|\s)src\s*=/i.test(match[1] ?? '')) continue;
    contents.push(match[2] ?? '');
  }
  return contents;
}

test.describe('built SPA content security policy', () => {
  test('hashes every inline script in index.html and never allows script unsafe-inline', () => {
    const html = readFileSync(path.join(buildDir, 'index.html'), 'utf8');
    const headers = readFileSync(path.join(buildDir, '_headers'), 'utf8');
    const directive = scriptDirective(headers);

    expect(directive, 'generated _headers must contain a script-src directive').not.toBe('');
    expect(directive).not.toContain("'unsafe-inline'");

    const inlineScripts = inlineScriptContents(html);
    expect(
      inlineScripts.length,
      'the SvelteKit build inlines its bootstrap script',
    ).toBeGreaterThan(0);

    for (const content of inlineScripts) {
      const hash = createHash('sha256').update(content, 'utf8').digest('base64');
      expect(directive, `missing hash for inline script: ${content.slice(0, 60)}`).toContain(
        `'sha256-${hash}'`,
      );
    }
  });

  test('loads the built app with zero CSP violations', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (
        message.type() === 'error' &&
        /content security policy|refused to (load|execute|connect)/i.test(message.text())
      ) {
        consoleErrors.push(message.text());
      }
    });

    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        window.__cspViolations?.push({
          directive: event.violatedDirective,
          blockedURI: event.blockedURI,
        });
      });
    });

    const response = await page.goto('/login');
    const csp = response?.headers()['content-security-policy'] ?? '';
    expect(csp, 'the built app must be served with a CSP header').not.toBe('');
    expect(scriptDirective(csp)).not.toContain("'unsafe-inline'");

    await expect(page.getByRole('heading', { name: 'Sign in to collab' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
