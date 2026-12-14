#!/usr/bin/env node
/*
 * Banned UI patterns — `pnpm lint:ui`. Rules come from
 * `docs/UI_DESIGN_SYSTEM.md` §9; each one prevents a regression the redesign
 * removed. Scope: every .svelte file under apps/web/src, plus the shell layout.
 *
 * Opting out: put `ui-rules-ignore: <reason>` in the line or the line directly
 * above the match. Use it only for generated markup or a genuinely custom
 * control, never to silence a styling regression.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'apps/web/src');
const UI_DIR = path.join(SRC, 'lib/components/ui');
// Official brand assets keep their own colours; they are not theme surfaces.
const BRAND_ASSETS = new Set([path.join(SRC, 'lib/components/ui/GoogleMark.svelte')]);

const problems = [];
const warnings = [];

async function collectSvelte(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectSvelte(full)));
    else if (entry.name.endsWith('.svelte')) files.push(full);
  }
  return files;
}

function relative(file) {
  return path.relative(ROOT, file);
}

function ignored(lines, index) {
  const line = lines[index] ?? '';
  const previous = lines[index - 1] ?? '';
  return line.includes('ui-rules-ignore') || previous.includes('ui-rules-ignore');
}

function report(list, file, line, message) {
  list.push(`${relative(file)}:${line} ${message}`);
}

/** Hard-coded colours belong in tokens.css / accents.css only. */
function checkColours(file, lines) {
  if (BRAND_ASSETS.has(file)) return;
  const colour = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
  lines.forEach((line, index) => {
    if (line.trimStart().startsWith('*') || line.trimStart().startsWith('//')) return;
    if (colour.test(line) && !ignored(lines, index)) {
      report(problems, file, index + 1, 'hard-coded colour (use a token)');
    }
  });
}

/**
 * `border border-border` is only for controls. Cards and panels separate with a
 * surface step; dividers use `border-line`.
 */
const CONTROL_TAGS = new Set(['input', 'select', 'textarea', 'button']);

function checkBorders(file, lines) {
  if (file.startsWith(UI_DIR)) return;
  for (const match of fileSourceMatchAll(lines)) {
    if (!/\bborder-border\b/.test(match.classes) || !/(^|\s)border(\s|$)/.test(match.classes)) {
      continue;
    }
    if (CONTROL_TAGS.has(match.tag) || /\bdata-control\b/.test(match.raw)) continue;
    report(
      problems,
      file,
      match.line,
      `<${match.tag}> uses "border border-border"; controls only — use border-line or a surface step`,
    );
  }
}

/** Matches elements that carry a class attribute, including multiline ones. */
function* fileSourceMatchAll(lines) {
  const source = lines.join('\n');
  for (const match of source.matchAll(/<([a-z][\w-]*)\b[^>]*?class="([^"]*)"[^>]*?>/gs)) {
    const line = source.slice(0, match.index).split('\n').length;
    yield { tag: match[1], classes: match[2], raw: match[0], line };
  }
}

/**
 * A hover toolbar that reserves space is banned. This is a warning: some
 * absolute elements only become transparent through a parent group.
 */
function checkOpacity(file, lines) {
  lines.forEach((line, index) => {
    if (!/\bopacity-0\b/.test(line)) return;
    if (!/\b(absolute|fixed)\b/.test(line)) return;
    if (/group-hover:|group-focus|focus-within|data-\[state|peer-/.test(line)) return;
    if (ignored(lines, index)) return;
    report(warnings, file, index + 1, 'opacity-0 absolute element without a reveal rule');
  });
}

function checkImportant(file, lines) {
  lines.forEach((line, index) => {
    if (line.trimStart().startsWith('*') || line.trimStart().startsWith('//')) return;
    if (line.includes('!important') && !ignored(lines, index)) {
      report(problems, file, index + 1, '!important outside app.css');
    }
  });
}

/** Buttons are `Button`/`IconButton`; raw pills drift in size and colour. */
function checkRawButtons(file, lines) {
  if (file.startsWith(UI_DIR)) return;
  const raw = /<(button|a)\b[^>]*class="([^"]*)"/gs;
  const source = lines.join('\n');
  for (const match of source.matchAll(raw)) {
    const line = source.slice(0, match.index).split('\n').length;
    if (!/inline-flex/.test(match[2]) || !/min-h-/.test(match[2])) continue;
    if (ignored(lines, line - 1)) continue;
    report(problems, file, line, `<${match[1]}> hand-styled button (use Button/IconButton)`);
  }
}

function checkShellWidth(file) {
  if (!relative(file).includes('lib/features/shell') && !relative(file).includes('routes/(app)')) {
    return;
  }
  return readFile(file, 'utf8').then((source) => {
    if (source.includes('max-w-5xl')) {
      report(problems, file, 1, 'max-w-5xl in shell layout (use max-w-2xl for forms)');
    }
  });
}

const files = await collectSvelte(SRC);
for (const file of files) {
  const source = await readFile(file, 'utf8');
  const lines = source.split('\n');
  checkColours(file, lines);
  checkBorders(file, lines);
  checkOpacity(file, lines);
  checkImportant(file, lines);
  checkRawButtons(file, lines);
  await checkShellWidth(file);
}

for (const warning of warnings) console.warn(`warning: ${warning}`);
for (const problem of problems) console.error(`error: ${problem}`);

if (problems.length > 0) {
  console.error(`\nlint:ui found ${problems.length} banned pattern(s).`);
  process.exit(1);
}
console.log(`lint:ui clean (${files.length} Svelte files, ${warnings.length} warning(s)).`);
