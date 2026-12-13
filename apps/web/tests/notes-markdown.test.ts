import { Editor } from '@tiptap/core';
import { isAllowedLink } from '$lib/markdown/links';
import { renderMarkdown } from '$lib/markdown/render';
import {
  createNoteEditorExtensions,
  getEditorMarkdown,
} from '$lib/features/notes/editor/extensions';
import { describe, expect, it } from 'vitest';

function roundTrip(markdown: string): {
  first: string;
  second: string;
  before: unknown;
  after: unknown;
} {
  const editor = createEditor(markdown);
  const before = editor.getJSON();
  const first = getEditorMarkdown(editor);
  editor.destroy();

  const reparsed = createEditor(first);
  const after = reparsed.getJSON();
  const second = getEditorMarkdown(reparsed);
  reparsed.destroy();

  return { first, second, before, after };
}

function createEditor(markdown: string): Editor {
  return new Editor({
    extensions: createNoteEditorExtensions(),
    content: markdown,
  });
}

describe('note Markdown serializer', () => {
  const constructs = [
    ['headings', '# Heading one\n\n## Heading two\n\n### Heading three'],
    ['emphasis', 'Some **bold**, *italic*, ~~strike~~ and `inline code`.'],
    ['bullet list', '- one\n- two\n  - nested'],
    // Regression: a mark that ends a prefixed block used to lose its opening
    // delimiter (and sibling text) in the tiptap-markdown serializer.
    ['emphasised bullet', '- **bold list item**'],
    ['trailing emphasis after text', '- take **notes** before lunch'],
    ['emphasised blockquote', '> **quoted**'],
    ['emphasised heading', '## **loud**'],
    ['ordered list', '1. first\n2. second'],
    ['checklist', '- [ ] unchecked\n- [x] checked'],
    ['quote', '> quoted text'],
    ['horizontal rule', 'Above\n\n---\n\nBelow'],
    ['code block', '```ts\nconst answer = 42;\n```'],
    ['links', '[website](https://example.com) and [email](mailto:person@example.com)'],
    ['table', '| A | B |\n| --- | --- |\n| 1 | 2 |'],
  ] as const;

  it.each(constructs)('round-trips %s without doc loss', (_label, markdown) => {
    const { first, second, before, after } = roundTrip(markdown);
    expect(after).toEqual(before);
    expect(second).toEqual(first);
  });

  it('keeps the stored format as Markdown', () => {
    const { first } = roundTrip(constructs.map(([, value]) => value).join('\n\n'));
    expect(first).toContain('# Heading one');
    expect(first).toContain('**bold**');
    expect(first).toContain('- [x] checked');
    expect(first).toContain('| A | B |');
    expect(first).not.toContain('<h1');
  });

  it('parses raw HTML as text rather than executable markup', () => {
    const editor = createEditor('<script>alert(1)</script>\n\nBold **text**');
    const markdown = getEditorMarkdown(editor);
    editor.destroy();

    expect(markdown).not.toContain('<script>');
    expect(renderMarkdown(markdown)).not.toContain('<script>');
  });
});

describe('link policy', () => {
  it('allows http, https and mailto only', () => {
    expect(isAllowedLink('https://example.com/a?b=1')).toBe(true);
    expect(isAllowedLink('http://example.com')).toBe(true);
    expect(isAllowedLink('mailto:person@example.com')).toBe(true);
    expect(isAllowedLink('javascript:alert(1)')).toBe(false);
    expect(isAllowedLink('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isAllowedLink('//example.com')).toBe(false);
    expect(isAllowedLink('/relative')).toBe(false);
    expect(isAllowedLink('ftp://example.com')).toBe(false);
    expect(isAllowedLink('')).toBe(false);
  });
});

describe('sanitizing Markdown renderer', () => {
  it('keeps supported formatting', () => {
    const html = renderMarkdown(
      [
        '# Title',
        '',
        '**bold** *italic* ~~strike~~ `code`',
        '',
        '- [x] done',
        '',
        '| A | B |',
        '| --- | --- |',
        '| 1 | 2 |',
        '',
        '[safe](https://example.com)',
      ].join('\n'),
    );

    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<input');
    expect(html).toContain('<table>');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('strips scripts, raw HTML, images and unsafe link schemes', () => {
    const html = renderMarkdown(
      [
        '<script>alert(1)</script>',
        '<img src=x onerror="alert(1)">',
        '<iframe src="https://evil.test"></iframe>',
        '[bad](javascript:alert(1))',
        '[data](data:text/html,<script>alert(1)</script>)',
        '[relative](/settings)',
        '<a href="https://safe.example" onclick="alert(1)">safe</a>',
      ].join('\n\n'),
    );

    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:text/html');
    expect(html).toContain('href="https://safe.example"');
    expect(html).toContain('relative');
  });
});
