import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { findForbiddenRoutes } from './check-no-test-routes.mjs';

const roots = [];
after(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), 'bundle-guard-'));
  roots.push(root);
  for (const [path, contents] of Object.entries(files)) {
    const full = join(root, path);
    await mkdir(join(full, '..'), { recursive: true });
    await writeFile(full, contents);
  }
  return root;
}

test('finds the marker in nested bundle files', async () => {
  const root = await fixture({
    '_app/entry.js': 'fetch("/api/v1/health")',
    '_app/nested/chunk.js': 'const route = "/__test/cron"',
    'index.html': '<html></html>',
  });

  assert.deepEqual(await findForbiddenRoutes(root), [join(root, '_app/nested/chunk.js')]);
});

test('passes a clean bundle', async () => {
  const root = await fixture({ '_app/entry.js': 'console.log("ok")' });
  assert.deepEqual(await findForbiddenRoutes(root), []);
});

test('ignores source maps', async () => {
  const root = await fixture({ '_app/entry.js.map': '{"sources":["/__test/cron"]}' });
  assert.deepEqual(await findForbiddenRoutes(root), []);
});

test('ignores binary files', async () => {
  const root = await fixture({ 'icon.png': Buffer.from([0x00, 0x2f, 0x5f, 0x5f, 0x74]) });
  assert.deepEqual(await findForbiddenRoutes(root), []);
});

test('rejects a missing bundle root', async () => {
  await assert.rejects(findForbiddenRoutes('/definitely-not-here'), /does not exist/);
});
