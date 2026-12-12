import MyTodosPage from '../src/routes/(app)/me/todos/+page.svelte';
import type { TodoDto } from '@collab/shared';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const todo = (id: string, text: string, extra: Partial<TodoDto> = {}): TodoDto => ({
  id,
  task: null,
  text,
  done: false,
  dueDate: null,
  position: id,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
  ...extra,
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('my todos page', () => {
  it('adds, completes and reorders standalone todos', async () => {
    const user = userEvent.setup();
    let standalone = [todo('a', 'First'), todo('b', 'Second')];
    const attached = [todo('c', 'Attached', { task: { id: 't1', title: 'Fix login' } })];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/todos?standalone=true')) return json({ items: standalone });
        if (url.endsWith('/api/v1/todos') && (init?.method ?? 'GET') === 'GET') {
          return json({ items: [...standalone, ...attached] });
        }
        if (url.endsWith('/api/v1/todos') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body)) as { text: string };
          const created = todo('c1', body.text);
          standalone = [...standalone, created];
          return json(created, 201);
        }
        if (url.endsWith('/api/v1/todos/a') && init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as { done: boolean };
          standalone = standalone.map((item) =>
            item.id === 'a' ? { ...item, done: body.done } : item,
          );
          return json(standalone[0]);
        }
        if (url.endsWith('/api/v1/todos/b/move')) {
          standalone = [standalone[1]!, standalone[0]!];
          return json(standalone[0]);
        }
        return json({ error: { code: 'internal', message: url } }, 500);
      }),
    );

    const { container } = render(MyTodosPage);
    await screen.findByText('First');
    expect(screen.getByRole('heading', { name: 'Fix login' })).toBeVisible();
    expect(screen.getByText(/Todos are private to you/)).toBeVisible();

    await user.type(screen.getByLabelText('Todo text'), 'Third');
    await user.click(screen.getByRole('button', { name: 'Add todo' }));
    await screen.findByText('Third');

    await user.click(screen.getByRole('checkbox', { name: 'Mark First as done' }));
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Mark First as not done' })).toBeChecked(),
    );

    await user.click(screen.getByRole('button', { name: 'Move Second up' }));
    await waitFor(() => {
      const labels = screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label'));
      expect(labels.indexOf('Mark Second as done')).toBeLessThan(
        labels.indexOf('Mark First as not done'),
      );
    });
    await expectNoViolations(container);
  });
});
