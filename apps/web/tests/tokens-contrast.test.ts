import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** WCAG 2.2 AA pairs from `docs/UI_DESIGN_SYSTEM.md` §2.3. */
const TOKENS_PATH = path.resolve(process.cwd(), 'src/lib/styles/tokens.css');
const ACCENTS_PATH = path.resolve(process.cwd(), 'src/lib/styles/accents.css');
const ACCENT_NAMES = ['indigo', 'blue', 'teal', 'green', 'orange', 'rose', 'violet'] as const;
type AccentName = (typeof ACCENT_NAMES)[number];

function parseBlock(css: string, selector: string): Record<string, string> {
  const block = new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css);
  if (!block) throw new Error(`Missing token block ${selector}`);
  const tokens: Record<string, string> = {};
  for (const match of block[1]!.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6});/g)) {
    tokens[match[1]!] = match[2]!;
  }
  return tokens;
}

function parseTheme(css: string, theme: 'dark' | 'light'): Record<string, string> {
  return parseBlock(css, `\\[data-theme='${theme}'\\]`);
}

function parseAccent(
  css: string,
  accent: AccentName,
  theme: 'dark' | 'light',
): Record<string, string> {
  return parseBlock(css, `\\[data-accent='${accent}'\\]\\[data-theme='${theme}'\\]`);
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

const SURFACES = ['bg', 'surface', 'surface-raised'] as const;

const PAIRS: ReadonlyArray<[string, string, number]> = [
  ...SURFACES.flatMap((background): Array<[string, string, number]> => [
    ['text', background, 4.5],
    ['text-muted', background, 4.5],
    ['text-subtle', background, 4.5],
    ['accent-fg', background, 4.5],
    ['danger', background, 4.5],
    ['success', background, 4.5],
    ['warning', background, 4.5],
    ['info', background, 4.5],
    ['border', background, 3],
    ['focus-ring', background, 3],
  ]),
  ['text', 'surface-hover', 4.5],
  ['text', 'surface-active', 4.5],
  ['text-muted', 'surface-hover', 4.5],
  ['accent-text', 'accent', 4.5],
  ['accent-text', 'accent-hover', 4.5],
  ['text-inverse', 'danger-solid', 4.5],
];

const css = readFileSync(TOKENS_PATH, 'utf8');
const accentsCss = readFileSync(ACCENTS_PATH, 'utf8');

describe.each(['dark', 'light'] as const)('%s theme token contrast', (theme) => {
  const tokens = parseTheme(css, theme);

  it.each(PAIRS)('%s on %s is at least %s:1', (foreground, background, minimum) => {
    const ratio = contrast(tokens[foreground]!, tokens[background]!);
    expect(Number(ratio.toFixed(2))).toBeGreaterThanOrEqual(minimum);
  });
});

describe.each(ACCENT_NAMES)('%s accent', (accent) => {
  describe.each(['dark', 'light'] as const)('in the %s theme', (theme) => {
    const tokens = parseAccent(accentsCss, accent, theme);

    it('sets every accent token', () => {
      for (const token of ['accent', 'accent-hover', 'accent-fg', 'focus-ring']) {
        expect(tokens[token], token).toMatch(/^#[0-9a-f]{6}$/);
      }
    });

    it('keeps white text legible on the filled accent', () => {
      for (const token of ['accent', 'accent-hover']) {
        expect(Number(contrast('#ffffff', tokens[token]!).toFixed(2))).toBeGreaterThanOrEqual(4.5);
      }
    });

    it.each(SURFACES)('keeps accent-fg legible on %s', (surface) => {
      const base = parseTheme(css, theme)[surface]!;
      expect(Number(contrast(tokens['accent-fg']!, base).toFixed(2))).toBeGreaterThanOrEqual(4.5);
    });

    it.each(SURFACES)('keeps the focus ring visible on %s', (surface) => {
      const base = parseTheme(css, theme)[surface]!;
      expect(Number(contrast(tokens['focus-ring']!, base).toFixed(2))).toBeGreaterThanOrEqual(3);
    });
  });
});
