import TaskComments from '$lib/features/tasks/TaskComments.svelte';
import { clearMentionResolveCache } from '$lib/features/chat/mentions/cache.svelte';
import type { CommentDto, ProjectMemberSummary } from '@collab/shared';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const ADMIN_ID = '01HZZZZZZZZZZZZZZZZZZZZZZ1';
const MEMBER_ID = '01HZZZZZZZZZZZZZZZZZZZZZZ2';

const members: ProjectMemberSummary[] = [
  { id: ADMIN_ID, name: 'Ada Admin', avatarUrl: null },
  { id: MEMBER_ID, name: 'Mia Member', avatarUrl: null },
];

const comment: CommentDto = {
  id: 'c-1',
  taskId: 'task-1',
  author: { id: ADMIN_ID, name: 'Ada Admin', avatarUrl: null },
  body: 'Looks good',
  createdAt: Date.now(),
  editedAt: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
  clearMentionResolveCache();
});

describe('TaskComments', () => {
  it('posts a mention, renders it as a chip and edits the comment', async () => {
    const user = userEvent.setup();
    let items: CommentDto[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/tasks/task-1/comments') && (init?.method ?? 'GET') === 'GET') {
        return json({ items, nextCursor: null });
      }
      if (url.endsWith('/api/v1/tasks/task-1/comments') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { body: string };
        const created: CommentDto = { ...comment, body: body.body };
        items = [created];
        return json(created, 201);
      }
      if (url.endsWith('/api/v1/task-comments/c-1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { body: string };
        const updated = { ...comment, body: body.body, editedAt: Date.now() };
        items = [updated];
        return json(updated);
      }
      if (url.endsWith('/api/v1/mentions/resolve') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          items: { type: string; id: string }[];
        };
        return json(
          body.items.map((item) => ({
            ...item,
            label: item.id === MEMBER_ID ? 'Mia Member' : 'Ada Admin',
            accessible: true,
          })),
        );
      }
      return json({ error: { code: 'internal', message: `unexpected ${url}` } }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(TaskComments, {
      props: { taskId: 'task-1', members, currentUserId: ADMIN_ID },
    });
    await screen.findByText('No comments yet.');

    await user.selectOptions(screen.getByLabelText('Mention'), MEMBER_ID);
    await user.click(screen.getByRole('button', { name: 'Insert mention' }));
    expect(screen.getByLabelText('Add a comment')).toHaveValue(`<@user:${MEMBER_ID}> `);
    await user.type(screen.getByLabelText('Add a comment'), 'please review');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));

    await screen.findByText('@Mia Member');
    expect(screen.getByText('please review')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const editor = screen.getByLabelText('Edit comment');
    await user.clear(editor);
    await user.type(editor, 'Updated comment');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByText('Updated comment')).toBeVisible());
    await expectNoViolations(container);
  });
});
