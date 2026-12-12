import TaskComments from '$lib/features/tasks/TaskComments.svelte';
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

const members: ProjectMemberSummary[] = [
  { id: 'u-1', name: 'Ada Admin', avatarUrl: null },
  { id: 'u-2', name: 'Mia Member', avatarUrl: null },
];

const comment: CommentDto = {
  id: 'c-1',
  taskId: 'task-1',
  author: { id: 'u-1', name: 'Ada Admin', avatarUrl: null },
  body: 'Looks good',
  createdAt: Date.now(),
  editedAt: null,
};

afterEach(() => vi.unstubAllGlobals());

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
      return json({ error: { code: 'internal', message: `unexpected ${url}` } }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(TaskComments, {
      props: { taskId: 'task-1', members, currentUserId: 'u-1' },
    });
    await screen.findByText('No comments yet.');

    await user.selectOptions(screen.getByLabelText('Mention'), 'u-2');
    await user.click(screen.getByRole('button', { name: 'Insert mention' }));
    expect(screen.getByLabelText('Add a comment')).toHaveValue('<@user:u-2> ');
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
