import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { isAllowedLink } from './links';

/**
 * Shared sanitizing Markdown renderer (NOTE-01, used by notes read-only mode
 * and later by chat/comments). Markdown is parsed with GFM (tables, task
 * lists, strikethrough) and the resulting HTML is sanitized with DOMPurify.
 *
 * The allow-list is deliberately small: no raw HTML beyond Markdown's own
 * output, no images, no embeds, no styles and no scripts. Anchors survive only
 * with http(s)/mailto hrefs; everything else loses its href.
 */
const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  's',
  'del',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'hr',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'input',
];

const ALLOWED_ATTRIBUTES = [
  'href',
  'title',
  'class',
  'align',
  'colspan',
  'rowspan',
  'start',
  'type',
  'checked',
  'disabled',
];

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  const element = node as Element;

  if (element.tagName === 'A') {
    const href = element.getAttribute('href');
    if (!href || !isAllowedLink(href)) {
      element.removeAttribute('href');
      element.removeAttribute('target');
      element.removeAttribute('rel');
      return;
    }

    if (/^https?:/i.test(href)) {
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener noreferrer');
    } else {
      element.removeAttribute('target');
      element.removeAttribute('rel');
    }
  }

  if (element.tagName === 'INPUT') {
    // Markdown task-list checkboxes only. Any raw-HTML form control is dropped.
    if (element.getAttribute('type') !== 'checkbox') {
      element.remove();
      return;
    }
    element.setAttribute('disabled', '');
    element.setAttribute('aria-hidden', 'true');
    element.removeAttribute('name');
    element.removeAttribute('value');
  }
});

/** Renders untrusted Markdown to sanitized HTML. */
export function renderMarkdown(markdown: string): string {
  if (!markdown.trim()) return '';

  const html = marked.parse(markdown, {
    async: false,
    gfm: true,
    breaks: false,
  }) as string;

  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
    FORBID_TAGS: ['img', 'script', 'style', 'iframe', 'object', 'embed', 'form', 'svg', 'math'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
}
