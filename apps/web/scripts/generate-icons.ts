import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

/**
 * Renders the PWA icons from the single brand source `static/icons/icon.svg`.
 * Replace that SVG (branding) and run `pnpm --filter @collab/web generate:icons`.
 */
const iconsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../static/icons');
const svg = await readFile(path.join(iconsDir, 'icon.svg'));
// The maskable variant needs a full-bleed background so OS shape masks cannot
// reveal transparent corners; it is authored separately.
const maskableSvg = await readFile(path.join(iconsDir, 'icon-maskable.svg'));

const targets: ReadonlyArray<{ file: string; size: number; source: Buffer }> = [
  { file: 'icon-192.png', size: 192, source: svg },
  { file: 'icon-512.png', size: 512, source: svg },
  { file: 'icon-maskable-512.png', size: 512, source: maskableSvg },
  { file: 'apple-touch-icon-180.png', size: 180, source: svg },
  { file: 'badge-72.png', size: 72, source: svg },
];

for (const { file, size, source } of targets) {
  const png = await sharp(source, { density: 384 }).resize(size, size).png().toBuffer();
  await writeFile(path.join(iconsDir, file), png);
  console.log(`Wrote ${path.relative(process.cwd(), path.join(iconsDir, file))} (${size}x${size})`);
}
