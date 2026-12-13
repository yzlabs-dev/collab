import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MARKER = '/__test';
const TEXT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.html', '.css', '.json', '.map', '.txt']);

/**
 * Returns every production file under `root` containing the test-only route
 * marker. Missing roots throw so a broken build cannot pass the guard silently.
 */
export async function findForbiddenRoutes(root, marker = MARKER) {
  const hits = [];
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new Error(`Bundle directory does not exist: ${root}`, { cause: error });
    }
    throw error;
  }

  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      hits.push(...(await findForbiddenRoutes(path, marker)));
      continue;
    }

    const extension = entry.name.slice(entry.name.lastIndexOf('.'));
    if (!TEXT_EXTENSIONS.has(extension)) {
      continue;
    }
    // Source maps embed the original sources but are not served: production
    // does not enable `upload_source_maps`, and a map is never a route.
    if (extension === '.map') {
      continue;
    }

    const contents = await readFile(path, 'utf8');
    if (contents.includes(marker)) {
      hits.push(path);
    }
  }

  return hits;
}

// Importing this module (the unit test does) must not scan the repo, so the CLI
// body only runs when the file is executed directly.
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const roots = process.argv.slice(2);
  if (roots.length === 0) {
    // Only shipped artifacts. `apps/api/dist` is the `tsc -b` typecheck output and
    // is not deployed; the Worker artifact is `.wrangler/bundle`, built by
    // `check:bundle` with `--env production`.
    roots.push('apps/web/build', 'apps/api/.wrangler/bundle');
  }

  let failed = false;
  for (const root of roots) {
    const hits = await findForbiddenRoutes(root);
    if (hits.length > 0) {
      failed = true;
      console.error(`Found test-only route marker ${MARKER} in production bundle:`);
      for (const hit of hits) {
        console.error(`  ${hit}`);
      }
    }
  }

  if (failed) {
    process.exit(1);
  }
  console.log(`No ${MARKER} routes in production bundles (${roots.join(', ')}).`);
}
