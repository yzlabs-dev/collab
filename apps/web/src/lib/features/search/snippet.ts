import { SEARCH_HIGHLIGHT_CLOSE, SEARCH_HIGHLIGHT_OPEN } from '@collab/shared';

export interface SnippetSegment {
  text: string;
  highlighted: boolean;
}

/**
 * Reverses the API's HTML escaping for the entities we emit. Unknown markup is
 * left alone so it can only ever become text.
 */
export function decodeSnippetHtml(value: string): string {
  return value
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&');
}

/**
 * Splits an API snippet into plain-text and highlighted runs. Callers render
 * the runs as text nodes (and `<mark>`), never as HTML, so escaped or hostile
 * content cannot inject markup.
 */
export function snippetSegments(snippet: string): SnippetSegment[] {
  const decoded = decodeSnippetHtml(snippet);
  const segments: SnippetSegment[] = [];
  const pattern = new RegExp(`[${SEARCH_HIGHLIGHT_OPEN}${SEARCH_HIGHLIGHT_CLOSE}]`, 'g');
  let cursor = 0;
  let highlighted = false;

  for (const match of decoded.matchAll(pattern)) {
    const start = match.index ?? 0;
    const text = decoded.slice(cursor, start);
    if (text) segments.push({ text, highlighted });
    highlighted = match[0] === SEARCH_HIGHLIGHT_OPEN;
    cursor = start + match[0].length;
  }

  const rest = decoded.slice(cursor);
  if (rest) segments.push({ text: rest, highlighted });
  return segments;
}
