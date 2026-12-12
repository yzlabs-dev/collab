import TaskTodos from '$lib/features/tasks/TaskTodos.svelte';
import type { TodoDto } from '@collab/shared';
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

const todo = (id: string, text: string, done = false): TodoDto => ({
  id,
  task: { id: 'task-1', title: 'Fix login' },
  text,
  done,
  dueDate: null,
  position: id,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
});

afterEach(() => vi.unstubAllGlobals());

describe('TaskTodos', () => {
  it('adds, completes and reorders private todos', async () => {
    const user = userEvent.setup();
    let items = [todo('t1', 'Write tests'), todo('t2', 'Ship it')];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/todos?taskId=') && (init?.method ?? 'GET') === 'GET') {
        return json({ items });
      }
      if (url.endsWith('/api/v1/todos') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { text: string };
        const created = todo('t3', body.text);
        items = [...items, created];
        return json(created, 201);
      }
      if (url.endsWith('/api/v1/todos/t1') && init?.method === 'PATCH') {
        items = items.map((item) => (item.id === 't1' ? { ...item, done: true } : item));
        return json(items[0]);
      }
      if (url.endsWith('/api/v1/todos/t2/move')) {
        items = [todo('t2', 'Ship it'), todo('t1', 'Write tests', true), todo('t3', 'Review')];
        return json(items[0]);
      }
      return json({ error: { code: 'internal', message: `unexpected ${url}` } }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(TaskTodos, { props: { taskId: 'task-1' } });
    await screen.findByText('Write tests');
    expect(screen.getByText('Only you can see these.')).toBeVisible();

    await user.type(screen.getByLabelText('Add a todo'), 'Review');
    await user.click(screen.getByRole('button', { name: 'Add todo' }));
    await screen.findByText('Review');

    await user.click(screen.getByRole('checkbox', { name: 'Mark Write tests as done' }));
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Mark Write tests as not done' })).toBeChecked(),
    );

    await user.click(screen.getByRole('button', { name: 'Move Ship it up' }));
    await waitFor(() => {
      const labels = screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label'));
      expect(labels[0]).toBe('Mark Ship it as done');
    });
    await expectNoViolations(container);
  });
});
