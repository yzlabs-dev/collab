import { createIdGenerator, type MessageDto } from '@collab/shared';
import Composer from '$lib/features/chat/Composer.svelte';
import MessageItem from '$lib/features/chat/MessageItem.svelte';
import { chatDrafts } from '$lib/features/chat/drafts.svelte';
import { clearMentionResolveCache } from '$lib/features/chat/mentions/cache.svelte';
import MentionPopover from '$lib/features/chat/mentions/MentionPopover.svelte';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ids = createIdGenerator();
const TASK_ID = ids.ulid();
const PRIVATE_TASK_ID = ids.ulid();
const CHANNEL_ID = ids.ulid();
const USER_ID = ids.ulid();
const MILO_ID = ids.ulid();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface ResolveItem {
  type: string;
  id: string;
}

function resolveBody(body: string): ResolveItem[] {
  return (JSON.parse(body) as { items: ResolveItem[] }).items;
}

function resolved(items: ResolveItem[]) {
  return items.map((item) => {
    if (item.type === 'user') return { ...item, label: 'Maria', accessible: true };
    if (item.id === TASK_ID) {
      return {
        ...item,
        label: 'Roadmap',
        url: `/projects/p1/tasks/${TASK_ID}`,
        accessible: true,
      };
    }
    return { ...item, accessible: false };
  });
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  chatDrafts.clear(CHANNEL_ID);
  clearMentionResolveCache();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('mention chips', () => {
  it('batches resolution and links readable items', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const items = resolveBody(String(init?.body ?? '{"items":[]}'));
      return json(resolved(items));
    });
    vi.stubGlobal('fetch', fetchMock);
    const message: MessageDto = {
      id: ids.ulid(),
      channelId: CHANNEL_ID,
      authorId: ids.ulid(),
      kind: 'user',
      body: `Hi <@user:${USER_ID}> see <@task:${TASK_ID}> and <@task:${PRIVATE_TASK_ID}>`,
      clientMsgId: null,
      createdAt: Date.now(),
      editedAt: null,
      deleted: false,
      reactions: [],
      attachments: [],
    };

    render(MessageItem, {
      props: {
        message,
        authorName: 'Sam',
        showHeader: true,
        viewerId: ids.ulid(),
        channelKind: 'workspace',
        onreact: vi.fn(),
        onedit: vi.fn(),
        ondelete: vi.fn(),
      },
    });

    expect(await screen.findByText('@Maria')).toBeVisible();
    const link = await screen.findByRole('link', { name: 'Mention: Roadmap' });
    expect(link).toHaveAttribute('href', `/projects/p1/tasks/${TASK_ID}`);
    expect(await screen.findByText('Private item')).toBeVisible();
    expect(screen.getByText('Private item').closest('a')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('highlights messages that mention the current user', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
        json(resolved(resolveBody(String(init?.body ?? '{"items":[]}')))),
      ),
    );
    const viewerId = ids.ulid();
    const message: MessageDto = {
      id: ids.ulid(),
      channelId: CHANNEL_ID,
      authorId: ids.ulid(),
      kind: 'user',
      body: `Heads up <@user:${viewerId}>`,
      clientMsgId: null,
      createdAt: Date.now(),
      editedAt: null,
      deleted: false,
      reactions: [],
      attachments: [],
    };
    const { container } = render(MessageItem, {
      props: {
        message,
        authorName: 'Sam',
        showHeader: true,
        viewerId,
        channelKind: 'workspace',
        onreact: vi.fn(),
        onedit: vi.fn(),
        ondelete: vi.fn(),
      },
    });
    expect(container.querySelector('article')?.getAttribute('aria-label')).toContain(
      'mentions you',
    );
    expect(screen.getByText('This message mentions you.')).toBeInTheDocument();
    await screen.findByText('@Maria');
  });
});

describe('mention popover', () => {
  it('searches after a 150 ms debounce, groups results and announces the count', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      json({
        users: [{ type: 'user', id: USER_ID, label: 'Maria' }],
        items: [{ type: 'task', id: TASK_ID, label: 'Roadmap', url: `/tasks/${TASK_ID}` }],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(MentionPopover, {
      props: {
        channelId: CHANNEL_ID,
        channelKind: 'project',
        memberCount: 3,
        query: 'r',
        listId: 'mention-list',
        onselect: vi.fn(),
      },
    });

    await vi.advanceTimersByTimeAsync(149);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const searchCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/mentions/search'));
    expect(searchCalls()).toHaveLength(1);

    const listbox = screen.getByRole('listbox', { name: 'Mention suggestions' });
    expect(listbox).toBeVisible();
    expect(screen.getByRole('group', { name: 'People' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'Everyone' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'Tasks' })).toBeVisible();
    expect(screen.getByRole('option', { name: '@Maria' })).toBeVisible();
    expect(screen.getByRole('option', { name: '@all' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('3 mention suggestions');
  });

  it('supports arrows, Enter and Escape from the composer', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () =>
      json({
        users: [
          { type: 'user', id: USER_ID, label: 'Maria' },
          { type: 'user', id: MILO_ID, label: 'Milo' },
        ],
        items: [],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const onsend = vi.fn();
    render(Composer, {
      props: { channelId: CHANNEL_ID, channelKind: 'project', memberCount: 3, onsend },
    });
    const textarea = screen.getByRole('combobox', { name: 'Message' });
    await user.click(textarea);
    await user.type(textarea, '@m');
    await waitFor(() => expect(screen.getByRole('listbox')).toBeVisible());
    await waitFor(() => expect(screen.getByRole('option', { name: '@Maria' })).toBeVisible());
    expect(screen.getByRole('option', { name: '@Maria' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: '@Milo' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(textarea).toHaveValue(`<@user:${MILO_ID}> `);
    expect(onsend).not.toHaveBeenCalled();
    clearMentionResolveCache();
  });

  it('closes with Escape without inserting', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({ users: [{ type: 'user', id: USER_ID, label: 'Maria' }], items: [] }),
      ),
    );
    render(Composer, {
      props: { channelId: CHANNEL_ID, channelKind: 'project', memberCount: 3, onsend: vi.fn() },
    });
    const textarea = screen.getByRole('combobox', { name: 'Message' });
    await user.click(textarea);
    await user.type(textarea, '@ma');
    await waitFor(() => expect(screen.getByRole('listbox')).toBeVisible());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    expect(textarea).toHaveValue('@ma');
  });
});
