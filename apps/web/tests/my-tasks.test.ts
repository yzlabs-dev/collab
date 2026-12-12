import MyTasksPage from '../src/routes/(app)/me/tasks/+page.svelte';
import type { ProjectDto, TaskDto } from '@collab/shared';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const project: ProjectDto = {
  id: 'p-1',
  name: 'Launch',
  description: '',
  status: 'active',
  createdBy: 'u-1',
  createdAt: 1,
  updatedAt: 1,
  archivedAt: null,
  progress: 50,
  members: [],
};

const task = (id: string, title: string, extra: Partial<TaskDto> = {}): TaskDto => ({
  id,
  projectId: null,
  milestoneId: null,
  title,
  description: '',
  status: 'todo',
  priority: 'medium',
  assignee: { id: 'u-1', name: 'Ada', avatarUrl: null },
  dueDate: null,
  position: id,
  visibility: 'private',
  createdBy: 'u-1',
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  completedAt: null,
  todosCount: 0,
  commentsCount: 0,
  ...extra,
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('my tasks page', () => {
  it('groups personal first and quick-adds a private task', async () => {
    const user = userEvent.setup();
    let personal = [task('t1', 'Buy milk')];
    const assigned = [task('t2', 'Ship release', { projectId: 'p-1', visibility: 'public' })];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/tasks?scope=personal'))
          return json({ items: personal, nextCursor: null });
        if (url.includes('/tasks?assigneeId=me'))
          return json({ items: assigned, nextCursor: null });
        if (url.endsWith('/api/v1/projects')) return json([project]);
        if (url.endsWith('/api/v1/tasks') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body)) as { title: string; description: string };
          const created = task('t3', body.title, { description: body.description });
          personal = [created, ...personal];
          return json(created, 201);
        }
        return json({ error: { code: 'internal', message: url } }, 500);
      }),
    );

    const { container } = render(MyTasksPage);
    await screen.findByRole('heading', { name: 'Personal' });
    expect(screen.getByRole('heading', { name: 'Launch' })).toBeVisible();
    expect(screen.getByText('Buy milk')).toBeVisible();

    await user.type(screen.getByLabelText('Personal task title'), 'Write notes');
    await user.click(screen.getByRole('button', { name: 'Add task' }));
    await screen.findByText('Write notes');
    await waitFor(() =>
      expect(screen.getByText('Personal task “Write notes” added.')).toBeVisible(),
    );
    await expectNoViolations(container);
  });

  it('filters by status and keeps overdue dates visible without color', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/tasks?scope=personal'))
          return json({
            items: [
              task('t1', 'Late', { dueDate: '2000-01-01' }),
              task('t2', 'Done', { status: 'done' }),
            ],
            nextCursor: null,
          });
        if (url.includes('/tasks?assigneeId=me')) return json({ items: [], nextCursor: null });
        if (url.endsWith('/api/v1/projects')) return json([]);
        return json({ error: { code: 'internal', message: url } }, 500);
      }),
    );

    render(MyTasksPage);
    await screen.findByText('Late');
    expect(screen.getAllByText(/Overdue/).length).toBeGreaterThan(0);

    await user.selectOptions(screen.getByLabelText('Status'), 'done');
    await waitFor(() => expect(screen.queryByText('Late')).not.toBeInTheDocument());
    expect(screen.getAllByText('Done').length).toBeGreaterThan(0);
  });
});
