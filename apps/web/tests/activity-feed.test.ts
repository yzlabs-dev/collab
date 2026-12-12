import ActivityFeed from '$lib/features/activity/ActivityFeed.svelte';
import { renderActivitySummary, type ActivityItemDto } from '@collab/shared';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const maria = { id: 'u-maria', name: 'Maria', avatarUrl: null };
const now = Date.now();

function update(id: string, minutesAgo: number): ActivityItemDto {
  const type = 'task.status_changed';
  return {
    id,
    type,
    actor: maria,
    entity: {
      type: 'task',
      id: 't-1',
      title: 'Roadmap',
      url: '/projects/p-1/tasks/t-1',
    },
    createdAt: now - minutesAgo * 60_000,
    summary: renderActivitySummary({ type, actorName: 'Maria', title: 'Roadmap' }),
  };
}

const grouped = [update('e4', 0), update('e3', 1), update('e2', 2), update('e1', 3)];

const older: ActivityItemDto = {
  id: 'e0',
  type: 'note.created',
  actor: { id: 'u-ada', name: 'Ada', avatarUrl: null },
  entity: { type: 'note', id: 'n-1', title: 'Brief', url: '/projects/p-1/notes?note=n-1' },
  createdAt: now - 60 * 60_000,
  summary: renderActivitySummary({ type: 'note.created', actorName: 'Ada', title: 'Brief' }),
};

afterEach(() => vi.unstubAllGlobals());

describe('ActivityFeed', () => {
  it('groups updates, links readable entities and loads more pages', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/projects/p-1/activity')) {
        if (url.includes('cursor=c1')) return json({ items: [older], nextCursor: null });
        return json({ items: grouped, nextCursor: 'c1' });
      }
      return json({ error: { code: 'internal', message: url } }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(ActivityFeed, {
      props: { scope: 'project', projectId: 'p-1', limit: 4 },
    });

    expect(await screen.findByText("Maria updated 'Roadmap' 4 times")).toBeVisible();
    const list = screen.getByRole('list', { name: 'Activity' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('img', { name: 'Maria' })).toBeVisible();

    const link = screen.getByRole('link', { name: "Maria updated 'Roadmap' 4 times" });
    expect(link).toHaveAttribute('href', '/projects/p-1/tasks/t-1');

    const time = container.querySelector('time')!;
    expect(time).toHaveAttribute('title');
    expect(time.getAttribute('aria-label')).toContain(new Date(now).getFullYear().toString());
    expect(time).toHaveTextContent('just now');

    await expectNoViolations(container);

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getByText("Ada created note 'Brief'")).toBeVisible());
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('shows the empty state when there is nothing to show', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ items: [], nextCursor: null })),
    );

    render(ActivityFeed, {
      props: { scope: 'personal', limit: 5, emptyTitle: 'Nothing yet' },
    });

    expect(await screen.findByText('Nothing yet')).toBeVisible();
  });
});
