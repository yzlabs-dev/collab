import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractInlineScriptContents, renderSecurityHeadersFile } from '@collab/shared';

/**
 * Post-build step: derive the CSP from the actual SvelteKit output.
 *
 * The static adapter inlines two scripts into `index.html` (the theme setter
 * from `src/app.html` and SvelteKit's bootstrap). Their SHA-256 hashes must be
 * in `script-src` or the browser blocks the app before hydration, so this runs
 * after `vite build` and writes `build/_headers` for Cloudflare static assets.
 *
 * `APP_ORIGIN` controls the `connect-src` WebSocket origin; it defaults to the
 * production host.
 */
const buildDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../build');
const origin = process.env.APP_ORIGIN ?? 'https://collab.yzlabs.dev';

const html = await readFile(path.join(buildDir, 'index.html'), 'utf8');
const scriptHashes = extractInlineScriptContents(html).map((content) =>
  createHash('sha256').update(content, 'utf8').digest('base64'),
);

const headers = renderSecurityHeadersFile({ origin, scriptHashes });
const scriptDirective = /script-src [^;]*/.exec(headers)?.[0] ?? '';
if (scriptDirective.includes("'unsafe-inline'")) {
  throw new Error(`Refusing to write a CSP with inline scripts: ${scriptDirective}`);
}

await writeFile(path.join(buildDir, '_headers'), headers);

console.log(
  `Wrote build/_headers with ${scriptHashes.length} inline script hash(es) for ${origin}`,
);
