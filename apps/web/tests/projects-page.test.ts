import ProjectsPage from '../src/routes/(app)/projects/+page.svelte';
import { projects } from '$lib/features/projects/store.svelte';
import { session } from '$lib/stores/session.svelte';
import type { ProjectDto } from '@collab/shared';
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
const member = { id: 'u-member', name: 'Mia Member', avatarUrl: null };

const project: ProjectDto = {
  id: 'p-1',
  name: 'Launch',
  description: '',
  status: 'active',
  createdBy: 'u-admin',
  createdAt: 1,
  updatedAt: 1,
  archivedAt: null,
  progress: 25,
  members: [{ id: 'u-admin', name: 'Ada Admin', avatarUrl: null }],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  session.user = admin;
  projects.reset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  session.user = null;
});

describe('projects page', () => {
  it('creates a project with selected members and announces success', async () => {
    const user = userEvent.setup();
    let createdBody: unknown;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/projects') && (init?.method ?? 'GET') === 'GET') return json([]);
      if (url.endsWith('/api/v1/users')) return json([member]);
      if (url.endsWith('/api/v1/projects') && init?.method === 'POST') {
        createdBody = JSON.parse(String(init.body));
        return json(
          { ...project, id: 'p-new', name: 'New launch', members: [project.members[0], member] },
          201,
        );
      }
      return json({ error: { code: 'internal', message: 'unexpected' } }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(ProjectsPage);
    await screen.findByRole('heading', { name: 'No projects yet' });
    await user.click(screen.getAllByRole('button', { name: 'New project' })[0]!);

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'New launch');
    await user.type(within(dialog).getByLabelText('Find people'), 'Mia');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Mia Member' }));
    await user.click(within(dialog).getByRole('button', { name: 'Create project' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(createdBody).toEqual({
      name: 'New launch',
      description: '',
      memberIds: ['u-member'],
    });
    expect(screen.getByText('New launch')).toBeInTheDocument();
    expect(screen.getByText(/created/i)).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it('archives after confirmation and shows the archived chip', async () => {
    const user = userEvent.setup();
    let current = { ...project };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/projects?includeArchived=true')) return json([current]);
      if (url.endsWith('/api/v1/projects') && (init?.method ?? 'GET') === 'GET')
        return json([current]);
      if (url.endsWith('/api/v1/projects/p-1/archive')) {
        current = { ...current, status: 'archived', archivedAt: Date.now() };
        return new Response(null, { status: 204 });
      }
      return json({ error: { code: 'internal', message: 'unexpected' } }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(ProjectsPage);
    await screen.findByRole('link', { name: 'Launch' });
    screen.getByRole('button', { name: 'Actions for Launch' }).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu', { hidden: true });
    await user.keyboard('{ArrowDown}{Enter}');

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Archive project' }));
    await waitFor(() => expect(screen.getByText('“Launch” archived.')).toBeInTheDocument());
    await user.click(screen.getByRole('checkbox', { name: 'Show archived' }));
    await waitFor(() => expect(screen.getByText('Archived')).toBeVisible());
  });
});
