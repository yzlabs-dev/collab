import type { SearchHitDto, SearchResponse } from '@collab/shared';
import { SEARCH_HIGHLIGHT_CLOSE, SEARCH_HIGHLIGHT_OPEN } from '@collab/shared';
import SearchBox from '$lib/features/search/SearchBox.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';
import { page } from '$app/state';
import { goto } from '$app/navigation';

vi.mock('$app/navigation', () => ({ goto: vi.fn(async () => {}) }));

function hit(id: string, title: string, overrides: Partial<SearchHitDto> = {}): SearchHitDto {
  return {
    type: 'notes',
    id,
    title,
    snippet: `${SEARCH_HIGHLIGHT_OPEN}${title}${SEARCH_HIGHLIGHT_CLOSE} body`,
    projectId: 'p-1',
    projectName: 'Launch',
    folderId: null,
    channelId: null,
    channelName: null,
    updatedAt: Date.UTC(2026, 0, 2),
    ...overrides,
  };
}

function response(items: SearchHitDto[]): SearchResponse {
  return {
    q: 'alpha',
    groups: [
      { type: 'projects', items: [] },
      { type: 'tasks', items: [] },
      { type: 'notes', items },
      { type: 'documents', items: [] },
      { type: 'messages', items: [] },
    ],
    total: items.length,
  };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  page.url = new URL('http://localhost/') as unknown as typeof page.url;
  vi.mocked(goto).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SearchBox', () => {
  it('focuses with the slash shortcut and shows a debounced top-five dropdown', async () => {
    const items = Array.from({ length: 7 }, (_, index) => hit(`n${index}`, `Alpha note ${index}`));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(response(items))),
    );
    const user = userEvent.setup();
    const { container } = render(SearchBox);

    await user.keyboard('/');
    const input = screen.getByRole('combobox', { name: 'Search' });
    expect(input).toHaveFocus();

    await user.type(input, 'alpha');
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(5);
    expect(options[0]).toHaveTextContent('Alpha note 0');
    expect(container.querySelector('mark')).toHaveTextContent('Alpha note 0');

    const fetchMock = vi.mocked(fetch);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/search?q=alpha&limit=5');
    await expectNoViolations(container);
  });

  it('moves with arrow keys, opens the active result and closes on Escape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(response([hit('n1', 'Alpha note'), hit('n2', 'Alpha plan')]))),
    );
    const user = userEvent.setup();
    render(SearchBox);

    const input = screen.getByRole('combobox', { name: 'Search' });
    await user.click(input);
    await user.type(input, 'alpha');
    await screen.findAllByRole('option');

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: /Alpha note/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{ArrowDown}{ArrowDown}');
    await user.keyboard('{ArrowUp}');
    await user.keyboard('{Enter}');
    expect(goto).toHaveBeenCalledWith('/projects/p-1/notes/n2');

    await user.click(input);
    await user.type(input, 'a');
    await screen.findAllByRole('option');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument());
  });

  it('submits the full results page when Enter has no active result', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(response([hit('n1', 'Alpha note')]))),
    );
    const user = userEvent.setup();
    render(SearchBox);

    const input = screen.getByRole('combobox', { name: 'Search' });
    await user.type(input, 'alpha note');
    await screen.findAllByRole('option');
    await user.keyboard('{Enter}');

    expect(goto).toHaveBeenCalledWith('/search?q=alpha%20note');
  });

  it('keeps hostile snippet text inert', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json(
          response([
            hit('n1', 'Danger', {
              snippet: `${SEARCH_HIGHLIGHT_OPEN}&lt;img src=x onerror=alert(1)&gt;${SEARCH_HIGHLIGHT_CLOSE}`,
            }),
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    const { container } = render(SearchBox);

    const input = screen.getByRole('combobox', { name: 'Search' });
    await user.type(input, 'danger');
    await screen.findAllByRole('option');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('mark')).toHaveTextContent('<img src=x onerror=alert(1)>');
  });
});
