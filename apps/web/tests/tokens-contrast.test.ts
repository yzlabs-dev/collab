import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** WCAG 2.2 AA: 4.5:1 text, 3:1 large text/UI boundaries (`FRONTEND_DESIGN.md` §3). */
const TOKENS_PATH = path.resolve(process.cwd(), 'src/lib/styles/tokens.css');

function parseTheme(css: string, theme: 'dark' | 'light'): Record<string, string> {
  const block = new RegExp(`:root\\[data-theme='${theme}'\\]\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css);
  if (!block) throw new Error(`Missing ${theme} token block`);
  const tokens: Record<string, string> = {};
  for (const match of block[1]!.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6});/g)) {
    tokens[match[1]!] = match[2]!;
  }
  return tokens;
}

function luminance(hex: string): number {
  const channels = hex
    .replace('#', '')
    .match(/../g)!
    .map((pair) => parseInt(pair, 16) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((left, right) => right - left);
  return (high! + 0.05) / (low! + 0.05);
}

const css = readFileSync(TOKENS_PATH, 'utf8');

describe.each(['dark', 'light'] as const)('%s theme token contrast', (theme) => {
  const tokens = parseTheme(css, theme);
  const pairs: [string, string, number][] = [
    ['text', 'bg', 4.5],
    ['text', 'surface', 4.5],
    ['text', 'surface-raised', 4.5],
    ['text-muted', 'surface', 4.5],
    ['text-muted', 'bg', 4.5],
    ['accent-text', 'accent', 4.5],
    ['danger', 'surface', 3],
    ['border', 'surface', 3],
    ['border', 'bg', 3],
    ['border', 'surface-raised', 3],
    ['border-strong', 'surface', 3],
    ['focus-ring', 'bg', 3],
    ['focus-ring', 'surface', 3],
  ];

  it.each(pairs)('%s on %s is at least %s:1', (foreground, background, minimum) => {
    const ratio = contrast(tokens[foreground]!, tokens[background]!);
    expect(Number(ratio.toFixed(2))).toBeGreaterThanOrEqual(minimum);
  });
});
