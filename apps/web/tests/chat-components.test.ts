import type { ChannelDto, ChannelMemberSummary, MessageDto } from '@collab/shared';
import ChannelList from '$lib/features/chat/ChannelList.svelte';
import Composer from '$lib/features/chat/Composer.svelte';
import MessageList from '$lib/features/chat/MessageList.svelte';
import type { PendingMessage } from '$lib/stores/messages.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const viewer = 'user-me';

function member(userId: string, name: string): ChannelMemberSummary {
  return { userId, name, avatarUrl: null, joinedAt: 1, muted: false, lastReadMessageId: null };
}

function channel(overrides: Partial<ChannelDto> = {}): ChannelDto {
  return {
    id: 'channel-1',
    kind: 'workspace',
    projectId: null,
    name: 'general',
    topic: 'Team-wide updates',
    parentType: null,
    parentId: null,
    parent: null,
    createdBy: 'user-1',
    createdAt: 1,
    updatedAt: 1,
    lastMessageId: null,
    archivedAt: null,
    unreadCount: 0,
    mentionCount: 0,
    muted: false,
    members: [member(viewer, 'Me'), member('user-2', 'Maria')],
    ...overrides,
  };
}

function message(id: string, overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id,
    channelId: 'channel-1',
    authorId: 'user-2',
    kind: 'user',
    body: `Body ${id}`,
    clientMsgId: null,
    createdAt: Date.UTC(2026, 0, 2, 12),
    editedAt: null,
    deleted: false,
    reactions: [],
    attachments: [],
    ...overrides,
  };
}

function pending(overrides: Partial<PendingMessage> = {}): PendingMessage {
  return {
    clientMsgId: 'client-1',
    channelId: 'channel-1',
    authorId: viewer,
    body: 'Failed body',
    createdAt: Date.UTC(2026, 0, 2, 13),
    status: 'failed',
    error: 'Network down',
    requestId: null,
    attachmentFileIds: [],
    shareDocumentIds: [],
    attachments: [],
    ...overrides,
  };
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('ChannelList', () => {
  it('groups channels, shows unread/mention badges and the side-chat group', async () => {
    const user = userEvent.setup();
    const onNewChannel = vi.fn();
    const { container } = render(ChannelList, {
      props: {
        channels: [
          channel({
            id: 'dm-1',
            kind: 'dm',
            name: null,
            members: [member(viewer, 'Me'), member('user-2', 'Maria')],
          }),
          channel({ id: 'ch-1', name: 'general', unreadCount: 3, mentionCount: 1 }),
          channel({
            id: 'ch-2',
            kind: 'project',
            projectId: 'project-1',
            name: 'launch',
          }),
          channel({ id: 'archived-1', name: 'old', archivedAt: 5 }),
        ],
        viewerId: viewer,
        selectedId: 'ch-1',
        hrefFor: (item: ChannelDto) => `/chat/${item.id}`,
        onNewChannel,
        onNewDm: vi.fn(),
        onBrowse: vi.fn(),
      },
    });

    expect(screen.getByRole('heading', { name: 'Direct messages' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Channels' })).toBeVisible();
    expect(screen.getByText('Projects')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Side chats' })).toBeVisible();
    expect(screen.getByText('No side chats yet.')).toBeVisible();
    expect(screen.getByText('3 unread messages, 1 mention')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Maria/ })).toHaveAttribute('href', '/chat/dm-1');
    expect(screen.getByRole('link', { name: /general/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: /old/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'New channel' }));
    expect(onNewChannel).toHaveBeenCalledOnce();
    await expectNoViolations(container);
  });

  it('nests side chats under their parent and hides archived ones until asked', async () => {
    const user = userEvent.setup();
    render(ChannelList, {
      props: {
        channels: [
          channel({
            id: 'side-1',
            kind: 'side',
            name: 'Launch task',
            parentType: 'task',
            parentId: 'task-1',
            parent: { type: 'task', id: 'task-1', title: 'Launch task' },
          }),
          channel({
            id: 'side-2',
            kind: 'side',
            name: 'Old side chat',
            parentType: 'task',
            parentId: 'task-1',
            parent: { type: 'task', id: 'task-1', title: 'Launch task' },
            archivedAt: 5,
          }),
        ],
        viewerId: viewer,
        hrefFor: (item: ChannelDto) => `/chat/${item.id}`,
        onNewChannel: vi.fn(),
        onNewDm: vi.fn(),
      },
    });

    expect(screen.getByRole('heading', { name: 'Launch task' })).toBeVisible();
    expect(screen.getByRole('link', { name: /Launch task/ })).toHaveAttribute(
      'href',
      '/chat/side-1',
    );
    expect(screen.queryByRole('link', { name: /Old side chat/ })).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('Show archived'));
    expect(screen.getByRole('link', { name: /Old side chat/ })).toBeVisible();
  });
});

describe('Composer', () => {
  it('sends on Enter, inserts a newline on Shift+Enter and keeps drafts per channel', async () => {
    const user = userEvent.setup();
    const onsend = vi.fn();
    const first = render(Composer, {
      props: { channelId: 'draft-channel', onsend },
    });

    const textarea = screen.getByLabelText('Message');
    await user.type(textarea, 'Hello team');
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    expect(textarea).toHaveValue('Hello team\n');
    expect(onsend).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(onsend).toHaveBeenCalledWith('Hello team', {
        attachmentFileIds: [],
        shareDocumentIds: [],
        attachments: [],
      }),
    );
    expect(textarea).toHaveValue('');
    first.unmount();

    render(Composer, { props: { channelId: 'draft-channel', onsend } });
    expect(screen.getByLabelText('Message')).toHaveValue('');
  });

  it('keeps a draft per channel across remounts', async () => {
    const user = userEvent.setup();
    const onsend = vi.fn();
    const first = render(Composer, {
      props: { channelId: 'persisted-draft', onsend },
    });
    await user.type(screen.getByLabelText('Message'), 'Unsent thought');
    first.unmount();

    render(Composer, { props: { channelId: 'persisted-draft', onsend } });
    expect(screen.getByLabelText('Message')).toHaveValue('Unsent thought');
  });

  it('disables sending in archived channels with an explanation', async () => {
    const onsend = vi.fn();
    render(Composer, {
      props: {
        channelId: 'archived',
        onsend,
        disabledReason: 'This channel is archived. Messaging is disabled.',
      },
    });

    expect(screen.getByLabelText('Message')).toBeDisabled();
    expect(screen.getByText(/Messaging is disabled/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(onsend).not.toHaveBeenCalled();
  });

  it('shows the composer hint once and stores that it was seen', async () => {
    const user = userEvent.setup();
    const first = render(Composer, { props: { channelId: 'hint-channel', onsend: vi.fn() } });

    await user.click(screen.getByLabelText('Message'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Type @ to mention');
    expect(localStorage.getItem('chat.composerHint')).toBe('1');
    first.unmount();

    render(Composer, { props: { channelId: 'hint-channel', onsend: vi.fn() } });
    await user.click(screen.getByLabelText('Message'));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('inserts a newline on Enter with a coarse pointer and sends via the button', async () => {
    const user = userEvent.setup();
    const onsend = vi.fn();
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query.includes('coarse'),
          media: query,
          onchange: null,
          addListener: () => undefined,
          removeListener: () => undefined,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );
    render(Composer, { props: { channelId: 'coarse-channel', onsend } });

    const textarea = screen.getByLabelText('Message');
    await user.type(textarea, 'Line one');
    await user.keyboard('{Enter}');
    expect(onsend).not.toHaveBeenCalled();
    expect(textarea).toHaveValue('Line one\n');

    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(onsend).toHaveBeenCalledWith('Line one', expect.any(Object)));
  });

  it('shows inline validation for a blocked attachment type', async () => {
    const user = userEvent.setup();
    render(Composer, { props: { channelId: 'attach', onsend: vi.fn() } });

    const file = new File(['binary'], 'malware.exe', { type: 'application/octet-stream' });
    await user.upload(screen.getByLabelText('Choose files to attach'), file);
    expect(await screen.findByRole('alert')).toHaveTextContent('blocked file type');
  });
});

describe('MessageList', () => {
  it('renders ascending messages, day separators, edits, deletions and failed retries', async () => {
    const user = userEvent.setup();
    const early = Date.UTC(2026, 0, 2, 9);
    const later = Date.UTC(2026, 0, 3, 10);
    const onretry = vi.fn();
    const { container } = render(MessageList, {
      props: {
        items: [
          message('m1', { createdAt: early, body: 'First **bold**' }),
          message('m2', { createdAt: early + 1000, editedAt: early + 2000 }),
          message('m3', { createdAt: later, deleted: true, body: '' }),
          message('m4', {
            createdAt: later + 1000,
            attachments: [
              {
                fileId: 'file-1',
                name: 'spec.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 2048,
                previewable: true,
              },
            ],
          }),
        ],
        pending: [pending()],
        members: [member(viewer, 'Me'), member('user-2', 'Maria')],
        viewerId: viewer,
        channelKind: 'workspace',
        announce: true,
        hasMoreBefore: false,
        loadingOlder: false,
        onloadolder: vi.fn(),
        onjumplatest: vi.fn(),
        onretry,
        onreact: vi.fn(),
        onedit: vi.fn(),
        ondelete: vi.fn(),
      },
    });

    const log = screen.getByRole('log', { name: 'Messages' });
    expect(log).toHaveAttribute('aria-live', 'polite');
    const text = log.textContent ?? '';
    expect(text.indexOf('First')).toBeLessThan(text.indexOf('Body m2'));
    expect(screen.getByText('This message was deleted.')).toBeVisible();
    expect(screen.getByText('(edited)')).toBeVisible();
    expect(screen.getByRole('link', { name: /Download spec.pdf/ })).toBeInTheDocument();
    expect(screen.getByText('Failed to send. Network down')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onretry).toHaveBeenCalledWith('client-1');
    await expectNoViolations(container);
  });

  it('sanitizes raw HTML and linkifies safe URLs', () => {
    const { container } = render(MessageList, {
      props: {
        items: [
          message('m1', {
            body: '<img src=x onerror=alert(1)><script>alert(1)</script> **bold** https://example.com',
          }),
        ],
        pending: [],
        members: [member(viewer, 'Me'), member('user-2', 'Maria')],
        viewerId: viewer,
        channelKind: 'workspace',
        announce: true,
        hasMoreBefore: false,
        loadingOlder: false,
        onloadolder: vi.fn(),
        onjumplatest: vi.fn(),
        onretry: vi.fn(),
        onreact: vi.fn(),
        onedit: vi.fn(),
        ondelete: vi.fn(),
      },
    });

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('bold').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'https://example.com' })).toHaveAttribute(
      'href',
      'https://example.com',
    );
  });

  it('turns off live announcements when the setting is disabled', () => {
    render(MessageList, {
      props: {
        items: [message('m1')],
        pending: [],
        members: [member(viewer, 'Me'), member('user-2', 'Maria')],
        viewerId: viewer,
        channelKind: 'workspace',
        announce: false,
        hasMoreBefore: false,
        loadingOlder: false,
        onloadolder: vi.fn(),
        onjumplatest: vi.fn(),
        onretry: vi.fn(),
        onreact: vi.fn(),
        onedit: vi.fn(),
        ondelete: vi.fn(),
      },
    });
    expect(screen.getByRole('log', { name: 'Messages' })).toHaveAttribute('aria-live', 'off');
  });
});
