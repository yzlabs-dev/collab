import type { ChannelDto } from '@collab/shared';
import SideChatsPanel from '$lib/features/chat/sidechats/SideChatsPanel.svelte';
import { session } from '$lib/stores/session.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const viewer = 'u-me';

const me = {
  id: viewer,
  email: 'me@example.com',
  name: 'Me',
  avatarUrl: null,
  role: 'member' as const,
  timezone: 'UTC',
};

function sideChat(overrides: Partial<ChannelDto> = {}): ChannelDto {
  return {
    id: 'side-1',
    kind: 'side',
    projectId: 'p-1',
    name: 'Launch task',
    topic: '',
    parentType: 'task',
    parentId: 'task-1',
    parent: { type: 'task', id: 'task-1', title: 'Launch task' },
    createdBy: viewer,
    createdAt: 1,
    updatedAt: 1,
    lastMessageId: null,
    archivedAt: null,
    unreadCount: 0,
    mentionCount: 0,
    muted: false,
    members: [
      {
        userId: viewer,
        name: 'Me',
        avatarUrl: null,
        joinedAt: 1,
        muted: false,
        lastReadMessageId: null,
      },
    ],
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  session.user = me;
});

afterEach(() => {
  vi.unstubAllGlobals();
  session.user = null;
});

describe('SideChatsPanel', () => {
  it('lists a parent side chat and reveals archived ones on request', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json([sideChat(), sideChat({ id: 'side-2', archivedAt: 5, name: 'Old' })])),
    );

    render(SideChatsPanel, {
      props: { parentType: 'task', parentId: 'task-1', parentTitle: 'Launch task' },
    });

    expect(await screen.findByRole('link', { name: /Launch task/ })).toHaveAttribute(
      'href',
      '/chat/side-1',
    );
    expect(screen.queryByRole('link', { name: /Old/ })).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('Show archived (1)'));
    expect(screen.getByRole('link', { name: /Old/ })).toBeVisible();
  });

  it('creates a side chat with the parent id and opens it', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/side-chats') && init?.method === 'POST') {
        return json(sideChat({ id: 'side-new' }), 201);
      }
      return json([]);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(SideChatsPanel, {
      props: { parentType: 'milestone', parentId: 'milestone-1', parentTitle: 'Milestone' },
    });
    await screen.findByText('No side chats yet.', { exact: false });
    await user.click(screen.getByRole('button', { name: 'New side chat' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([input, init]) => String(input).includes('/api/v1/side-chats') && init?.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String(call![1]!.body))).toEqual({
        parentType: 'milestone',
        parentId: 'milestone-1',
      });
    });
  });
});
