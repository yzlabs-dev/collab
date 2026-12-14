import type { TaskDto } from '@collab/shared';
import TaskCard from '$lib/features/tasks/TaskCard.svelte';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const task: TaskDto = {
  id: 'task-1',
  projectId: 'project-1',
  milestoneId: null,
  title: 'Fix login',
  description: '',
  status: 'todo',
  priority: 'high',
  assignee: { id: 'user-1', name: 'Ada', avatarUrl: null },
  dueDate: '2020-01-01',
  position: 'a0',
  visibility: 'private',
  createdBy: 'user-1',
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  completedAt: null,
  todosCount: 2,
  commentsCount: 0,
};

const lastIdByStatus = {
  todo: 'task-1',
  in_progress: null,
  in_review: null,
  done: null,
};

describe('TaskCard', () => {
  it('shows priority, due, private and todo counts as text', async () => {
    const { container } = render(TaskCard, {
      props: { task, lastIdByStatus, onmove: vi.fn() },
    });
    expect(screen.getByRole('link', { name: 'Fix login' })).toHaveAttribute(
      'href',
      '/projects/project-1/tasks/task-1',
    );
    expect(screen.getByText('High')).toBeVisible();
    expect(screen.getByText(/Overdue/)).toBeVisible();
    expect(screen.getByText('Private')).toBeVisible();
    expect(screen.getByText('2 todos')).toBeVisible();
    await expectNoViolations(container);
  });

  it('moves without dragging through the Move to menu', async () => {
    const user = userEvent.setup();
    const onmove = vi.fn();
    render(TaskCard, { props: { task, lastIdByStatus, onmove } });

    screen.getByRole('button', { name: /Move to… Fix login/ }).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu', { hidden: true });
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');

    expect(onmove).toHaveBeenCalledWith('in_progress', null);
  });
});
