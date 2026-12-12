import type { SearchHitDto, SearchResponse } from '@collab/shared';
import SearchResults from '$lib/features/search/SearchResults.svelte';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

function hit(id: string, title: string, overrides: Partial<SearchHitDto> = {}): SearchHitDto {
  return {
    type: 'notes',
    id,
    title,
    snippet: title,
    projectId: 'p-1',
    projectName: 'Launch',
    folderId: null,
    channelId: null,
    channelName: null,
    updatedAt: 1,
    ...overrides,
  };
}

const response: SearchResponse = {
  q: 'alpha',
  groups: [
    { type: 'projects', items: [] },
    { type: 'tasks', items: [] },
    {
      type: 'notes',
      items: [hit('n1', 'Alpha note'), hit('n2', 'Alpha plan')],
    },
    { type: 'documents', items: [] },
    {
      type: 'messages',
      items: [
        hit('m1', 'general', {
          type: 'messages',
          projectId: null,
          channelId: 'c-1',
          channelName: 'general',
          projectName: null,
        }),
      ],
    },
  ],
  total: 3,
};

describe('SearchResults', () => {
  it('groups results and links each item to its resource', async () => {
    const { container } = render(SearchResults, { props: { response, query: 'alpha' } });

    expect(screen.getByRole('heading', { name: /Notes/ })).toBeVisible();
    expect(screen.getByRole('heading', { name: /Messages/ })).toBeVisible();
    expect(screen.queryByRole('heading', { name: /Tasks/ })).not.toBeInTheDocument();
    expect(screen.getByText('3 results for “alpha”')).toBeVisible();

    expect(screen.getByRole('link', { name: /Alpha note/ })).toHaveAttribute(
      'href',
      '/projects/p-1/notes/n1',
    );
    expect(screen.getByRole('link', { name: /general/ })).toHaveAttribute(
      'href',
      '/chat/c-1?around=m1',
    );
    await expectNoViolations(container);
  });

  it('moves focus between results with Arrow, Home and End', async () => {
    const user = userEvent.setup();
    render(SearchResults, { props: { response, query: 'alpha' } });
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(3);

    links[0]?.focus();
    await user.keyboard('{ArrowDown}');
    expect(links[1]).toHaveFocus();
    await user.keyboard('{End}');
    expect(links[2]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(links[0]).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(links[2]).toHaveFocus();
  });

  it('shows an empty state and error/loading messages', async () => {
    const { rerender } = render(SearchResults, {
      props: {
        response: { q: 'zzz', groups: [], total: 0 },
        query: 'zzz',
      },
    });
    expect(screen.getByText(/No matches/)).toBeVisible();

    await rerender({ response: null, loading: true, error: '', query: 'zzz' });
    expect(screen.getByRole('status')).toHaveTextContent('Searching');

    await rerender({ response: null, loading: false, error: 'Search failed', query: 'zzz' });
    expect(screen.getByRole('alert')).toHaveTextContent('Search failed');
  });
});
