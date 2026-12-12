import MilestonesPage from '../src/routes/(app)/projects/[id]/milestones/+page.svelte';
import { PROJECT_CONTEXT } from '$lib/features/projects/context';
import { session } from '$lib/stores/session.svelte';
import type { MilestoneDto, ProjectDto } from '@collab/shared';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const admin = {
  id: 'u-admin',
  email: 'admin@example.com',
  name: 'Ada Admin',
  avatarUrl: null,
  role: 'admin' as const,
  timezone: 'UTC',
};

const project: ProjectDto = {
  id: 'p-1',
  name: 'Launch',
  description: '',
  status: 'active',
  createdBy: 'u-admin',
  createdAt: 1,
  updatedAt: 1,
  archivedAt: null,
  progress: 20,
  members: [{ id: 'u-admin', name: 'Ada Admin', avatarUrl: null }],
};

const milestone = (id: string, title: string, extra: Partial<MilestoneDto> = {}): MilestoneDto => ({
  id,
  projectId: 'p-1',
  title,
  description: '',
  dueDate: null,
  status: 'open',
  completedAt: null,
  position: id,
  createdBy: 'u-admin',
  createdAt: 1,
  updatedAt: 1,
  percent: 50,
  taskCounts: { total: 2, done: 1 },
  ...extra,
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderPage() {
  return render(MilestonesPage, {
    context: new Map([[PROJECT_CONTEXT, { project, refresh: async () => {} }]]),
  });
}

beforeEach(() => {
  session.user = admin;
});

afterEach(() => {
  vi.unstubAllGlobals();
  session.user = null;
});

describe('milestones page', () => {
  it('shows progress, overdue text and toggles completion in place', async () => {
    const user = userEvent.setup();
    let items = [
      milestone('m1', 'Design', { dueDate: '2000-01-01' }),
      milestone('m2', 'Launch', { status: 'completed', percent: 100 }),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/milestones') && (init?.method ?? 'GET') === 'GET') return json(items);
        if (url.endsWith('/milestones/m1') && init?.method === 'PATCH') {
          items = items.map((item) =>
            item.id === 'm1'
              ? { ...item, status: 'completed', percent: 100, taskCounts: { total: 2, done: 2 } }
              : item,
          );
          return json(items[0]);
        }
        return json({ error: { code: 'internal', message: url } }, 500);
      }),
    );

    const { container } = renderPage();
    await screen.findByRole('heading', { name: 'Design' });

    expect(screen.getByText('Overdue')).toBeVisible();
    expect(screen.getAllByText('1 of 2 tasks')[0]).toBeVisible();
    expect(screen.getByText('Completed')).toBeVisible();
    expect(screen.getByText('Open')).toBeVisible();

    await user.click(screen.getByRole('checkbox', { name: 'Mark Design as completed' }));
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Mark Design as open' })).toBeChecked(),
    );
    expect(screen.getByText('2 of 2 tasks')).toBeVisible();
    await expectNoViolations(container);
  });

  it('reorders with the keyboard menu and rolls back on failure', async () => {
    const user = userEvent.setup();
    const items = [milestone('m1', 'First'), milestone('m2', 'Second')];
    let moveCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/milestones') && (init?.method ?? 'GET') === 'GET') return json(items);
        if (url.endsWith('/m1/move')) {
          moveCalls += 1;
          return json(items[0], 500);
        }
        return json({ error: { code: 'internal', message: url } }, 500);
      }),
    );

    renderPage();
    await screen.findByRole('heading', { name: 'First' });

    await user.click(screen.getByRole('button', { name: 'Reorder First' }));
    await user.click(await screen.findByText('Move down'));
    await waitFor(() => expect(moveCalls).toBe(1));
    const headings = screen.getAllByRole('heading', { level: 3 }).map((node) => node.textContent);
    expect(headings).toEqual(['First', 'Second']);
  });

  it('creates a milestone after validating the title and warns before delete', async () => {
    const user = userEvent.setup();
    let items = [milestone('m1', 'Design')];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/projects/p-1/milestones') && (init?.method ?? 'GET') === 'GET') {
          return json(items);
        }
        if (url.includes('/projects/p-1/milestones') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body)) as { title: string; dueDate: string | null };
          const created = milestone('m3', body.title, { dueDate: body.dueDate });
          items = [...items, created];
          return json(created, 201);
        }
        return json({ error: { code: 'internal', message: url } }, 500);
      }),
    );

    renderPage();
    await screen.findByRole('heading', { name: 'Design' });

    await user.click(screen.getByRole('button', { name: 'New milestone' }));
    const dialog = await screen.findByRole('dialog', { name: 'New milestone' });
    await user.click(within(dialog).getByRole('button', { name: 'Create milestone' }));
    expect(within(dialog).getByText('Add a title.')).toBeVisible();

    await user.type(within(dialog).getByLabelText('Title'), 'Launch');
    await user.click(within(dialog).getByRole('button', { name: 'Create milestone' }));
    await screen.findByRole('heading', { name: 'Launch' });

    await user.click(screen.getByRole('button', { name: 'Delete Design' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete milestone?' });
    expect(within(confirm).getByText(/unlinked from this milestone/i)).toBeVisible();
    expect(within(confirm).getByRole('button', { name: 'Delete milestone' })).toBeVisible();
  });
});
