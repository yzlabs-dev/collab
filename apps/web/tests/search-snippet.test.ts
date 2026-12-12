import { SEARCH_HIGHLIGHT_CLOSE, SEARCH_HIGHLIGHT_OPEN } from '@collab/shared';
import SnippetText from '$lib/features/search/SnippetText.svelte';
import { decodeSnippetHtml, snippetSegments } from '$lib/features/search/snippet';
import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';

describe('search snippets', () => {
  it('splits highlight markers into plain and highlighted runs', () => {
    expect(
      snippetSegments(`alpha ${SEARCH_HIGHLIGHT_OPEN}bravo${SEARCH_HIGHLIGHT_CLOSE} charlie`),
    ).toEqual([
      { text: 'alpha ', highlighted: false },
      { text: 'bravo', highlighted: true },
      { text: ' charlie', highlighted: false },
    ]);
  });

  it('decodes only the entities the API emits', () => {
    expect(decodeSnippetHtml('&lt;b&gt; &amp; &quot;x&quot; &#39;y&#39;')).toBe('<b> & "x" \'y\'');
    // A literal "&lt;" in user text arrives as "&amp;lt;" and must stay text.
    expect(decodeSnippetHtml('&amp;lt;')).toBe('&lt;');
  });

  it('renders hostile snippet content as text, never as elements', () => {
    const snippet = `Hello ${SEARCH_HIGHLIGHT_OPEN}&lt;img src=x onerror=alert(1)&gt;${SEARCH_HIGHLIGHT_CLOSE} &lt;script&gt;alert(1)&lt;/script&gt;`;
    const { container } = render(SnippetText, { props: { snippet } });

    const mark = container.querySelector('mark');
    expect(mark?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toBe(
      'Hello <img src=x onerror=alert(1)> <script>alert(1)</script>',
    );
  });
});
