import { writeFileSync } from 'node:fs';

/**
 * `apps/api/src/app.ts` (and the CSRF middleware) read `__TEST_SUPPORT__`, which
 * Wrangler/esbuild substitute at build time. `tsx` has no define step, so the
 * identifier would throw a ReferenceError on import. Seed it as a global with
 * the production value before the app module is evaluated — hence the dynamic
 * import: static imports are hoisted and would run first.
 */
(globalThis as { __TEST_SUPPORT__?: boolean }).__TEST_SUPPORT__ = false;

const { app, openApiDocumentConfig } = await import('../../apps/api/src/app');

const document = app.getOpenAPI31Document(openApiDocumentConfig);
const output = new URL('../../apps/api/openapi.snapshot.json', import.meta.url);

writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`);
console.log(`Wrote ${output.pathname}`);
