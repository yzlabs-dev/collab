import type { ProjectDto, SearchResponse } from '@collab/shared';
import { page } from '$app/state';
import { goto } from '$app/navigation';
import SearchPage from '../src/routes/(app)/search/+page.svelte';
import { projects } from '$lib/features/projects/store.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

vi.mock('$app/navigation', () => ({ goto: vi.fn(async () => {}) }));

const project: ProjectDto = {
  id: 'p-1',
  name: 'Launch',
  description: '',
  status: 'active',
  createdBy: 'u-1',
  createdAt: 1,
  updatedAt: 1,
  archivedAt: null,
  progress: 0,
  members: [],
};

const results: SearchResponse = {
  q: 'alpha',
  groups: [
    { type: 'projects', items: [] },
    { type: 'tasks', items: [] },
    {
      type: 'notes',
      items: [
        {
          type: 'notes',
          id: 'n1',
          title: 'Alpha note',
          snippet: 'Alpha note body',
          projectId: 'p-1',
          projectName: 'Launch',
          folderId: null,
          channelId: null,
          channelName: null,
          updatedAt: 1,
        },
      ],
    },
    { type: 'documents', items: [] },
    { type: 'messages', items: [] },
  ],
  total: 1,
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  page.url = new URL('http://localhost/search?q=alpha') as unknown as typeof page.url;
  projects.reset();
  vi.mocked(goto).mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/projects')) return json([project]);
      if (url.includes('/api/v1/search?')) return json(results);
      return json({ error: { code: 'internal', message: url } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('search results page', () => {
  it('loads ?q results and sends type and project filters through the URL', async () => {
    const user = userEvent.setup();
    const { container } = render(SearchPage);

    expect(await screen.findByRole('link', { name: /Alpha note/ })).toHaveAttribute(
      'href',
      '/projects/p-1/notes/n1',
    );
    expect(screen.getByRole('region', { name: 'Search results' })).toHaveTextContent(
      '1 result for',
    );
    await expectNoViolations(container);

    await user.click(screen.getByRole('checkbox', { name: 'Task' }));
    await waitFor(() => {
      const last = String(vi.mocked(goto).mock.calls.at(-1)?.[0]);
      expect(last).toContain('types=projects%2Cnotes%2Cdocuments%2Cmessages');
      expect(last).toContain('q=alpha');
    });

    await screen.findByRole('option', { name: 'Launch' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Project' }), 'p-1');
    await waitFor(() => {
      const last = String(vi.mocked(goto).mock.calls.at(-1)?.[0]);
      expect(last).toContain('projectId=p-1');
    });
  });
});
