import NotificationBell from '$lib/features/notifications/NotificationBell.svelte';
import { notifications } from '$lib/stores/notifications.svelte';
import type { NotificationDto } from '@collab/shared';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

function notification(index: number, read = false): NotificationDto {
  return {
    id: `notification-${index}`,
    type: 'task.assigned',
    critical: false,
    projectId: null,
    entityType: 'task',
    entityId: `task-${index}`,
    actorId: null,
    title: `Notification ${index}`,
    body: `Body for notification ${index}`,
    url: `/me/tasks/task-${index}`,
    createdAt: Date.UTC(2026, 0, 1, 0, index),
    readAt: read ? Date.UTC(2026, 0, 1, 1) : null,
    acknowledgedAt: null,
  };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

const items = Array.from({ length: 12 }, (_, index) => notification(12 - index));

beforeEach(() => {
  notifications.reset();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/notifications/unread-count')) return json({ count: 12 });
      if (url.includes('/notification-preferences')) {
        return json({ items: [], mutedProjectIds: [] });
      }
      if (url.includes('/notifications/read-all')) return new Response(null, { status: 204 });
      if (url.includes('/notifications?')) return json({ items, nextCursor: null });
      if (url.includes('/notifications/') && (init?.method ?? 'GET') === 'POST') {
        return new Response(null, { status: 204 });
      }
      return json({});
    }),
  );
});

afterEach(() => {
  notifications.reset();
  vi.unstubAllGlobals();
});

describe('NotificationBell', () => {
  it('uses a text alternative for the count and shows the latest ten', async () => {
    const user = userEvent.setup();
    render(NotificationBell);

    const trigger = await screen.findByRole('button', { name: '12 unread notifications' });
    await user.click(trigger);

    const menu = await screen.findByRole('menu', { hidden: true });
    expect(within(menu).getByText('Notification 12')).toBeInTheDocument();
    expect(within(menu).getByText('Notification 3')).toBeInTheDocument();
    expect(within(menu).queryByText('Notification 2')).not.toBeInTheDocument();
    await expectNoViolations(document.body);
  });

  it('marks all read from the dropdown', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.mocked(fetch);
    render(NotificationBell);

    await user.click(await screen.findByRole('button', { name: '12 unread notifications' }));
    const menu = await screen.findByRole('menu', { hidden: true });
    await user.click(within(menu).getByText('Mark all read'));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/notifications/read-all',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    });
  });
});
