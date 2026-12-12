import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

/**
 * Renders the PWA icons from the single brand source `static/icons/icon.svg`.
 * Replace that SVG (branding) and run `pnpm --filter @collab/web generate:icons`.
 */
const iconsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../static/icons');
const source = path.join(iconsDir, 'icon.svg');
const svg = await readFile(source);

const targets: ReadonlyArray<{ file: string; size: number }> = [
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'icon-maskable-512.png', size: 512 },
  { file: 'apple-touch-icon-180.png', size: 180 },
  { file: 'badge-72.png', size: 72 },
];

for (const { file, size } of targets) {
  const png = await sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();
  await writeFile(path.join(iconsDir, file), png);
  console.log(`Wrote ${path.relative(process.cwd(), path.join(iconsDir, file))} (${size}x${size})`);
}
