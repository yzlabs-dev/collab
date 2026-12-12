import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { ensureBootstrap } from '../apps/api/src/services/bootstrap';

const root = resolve(import.meta.dirname, '..');

function readDevVars(): Record<string, string> {
  try {
    const contents = readFileSync(resolve(root, 'apps/api/.dev.vars'), 'utf8');
    return Object.fromEntries(
      contents
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#') && line.includes('='))
        .map((line) => {
          const index = line.indexOf('=');
          return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
        }),
    );
  } catch {
    return {};
  }
}

const devVars = readDevVars();
const email = process.env.BOOTSTRAP_ADMIN_EMAIL ?? devVars.BOOTSTRAP_ADMIN_EMAIL;
if (!email) {
  console.error('Set BOOTSTRAP_ADMIN_EMAIL (env var or apps/api/.dev.vars) before bootstrapping.');
  process.exitCode = 1;
} else {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    configPath: resolve(root, 'apps/api/wrangler.jsonc'),
    persist: { path: resolve(root, 'apps/api/.wrangler/state/v3') },
  });

  try {
    await ensureBootstrap({ DB: proxy.env.DB, BOOTSTRAP_ADMIN_EMAIL: email });
    console.log(`Bootstrap complete for ${email} (first admin and workspace #general).`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await proxy.dispose();
  }
}
