import MembersPage from '../src/routes/(app)/admin/members/+page.svelte';
import InvitesPage from '../src/routes/(app)/admin/invites/+page.svelte';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const admin = {
  id: 'u-admin',
  email: 'admin@example.com',
  name: 'Ada Admin',
  role: 'admin',
  status: 'active',
  lastLoginAt: Date.UTC(2026, 0, 2, 9),
};
const member = {
  id: 'u-member',
  email: 'member@example.com',
  name: 'Mia Member',
  role: 'member',
  status: 'active',
  lastLoginAt: null,
};

const invite = {
  id: 'inv-1',
  email: 'new@example.com',
  status: 'open',
  invitedBy: 'Ada Admin',
  createdAt: Date.UTC(2026, 0, 1),
  expiresAt: Date.UTC(2026, 0, 8),
  lastSentAt: Date.UTC(2026, 0, 1),
  sendCount: 1,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('admin members page', () => {
  it('promotes a member after confirmation and announces success', async () => {
    let users = [admin, member];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/users') && (init?.method ?? 'GET') === 'GET') {
        return json(users);
      }
      if (url.endsWith('/api/v1/admin/users/u-member') && init?.method === 'PATCH') {
        users = users.map((user) => (user.id === 'u-member' ? { ...user, role: 'admin' } : user));
        return json(users[1]);
      }
      return json({ error: { code: 'internal', message: 'unexpected' } }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    const { container } = render(MembersPage);

    expect(await screen.findByText('Mia Member')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Promote Mia Member to admin' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Promote to admin\?/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Promote' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/admin/users/u-member',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Member promoted to admin.');
    await expectNoViolations(container);
  });

  it('shows the last-admin message and keeps the dialog open', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return json([admin]);
      return json(
        { error: { code: 'last_admin', message: 'At least one active admin is required' } },
        409,
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    render(MembersPage);
    await screen.findByText('Ada Admin');
    await user.click(screen.getByRole('button', { name: 'Demote Ada Admin to member' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Demote' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /last active admin cannot be demoted/i,
    );
    expect(dialog).toBeInTheDocument();
  });
});

describe('admin invites page', () => {
  it('sends an invite, shows email status, resends and revokes', async () => {
    let invites = [invite];
    let log = [
      {
        id: 'e1',
        toEmail: 'new@example.com',
        template: 'invite',
        status: 'sent',
        createdAt: 2,
        error: null,
      },
    ];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/invites') && (init?.method ?? 'GET') === 'GET') {
        return json(invites);
      }
      if (url.endsWith('/api/v1/admin/email-log')) return json({ items: log });
      if (url.endsWith('/api/v1/admin/invites') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { email: string };
        invites = [{ ...invite, id: 'inv-2', email: body.email, sendCount: 1 }, ...invites];
        log = [
          {
            id: 'e2',
            toEmail: body.email,
            template: 'invite',
            status: 'sent',
            createdAt: 3,
            error: null,
          },
          ...log,
        ];
        return json(invites[0], 201);
      }
      if (url.endsWith('/resend') && init?.method === 'POST') {
        invites = invites.map((item) => ({ ...item, sendCount: item.sendCount + 1 }));
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/v1/admin/invites/inv-1') && init?.method === 'DELETE') {
        invites = invites.map((item) => ({ ...item, status: 'revoked' }));
        return new Response(null, { status: 204 });
      }
      return json({ error: { code: 'internal', message: 'unexpected' } }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    const { container } = render(InvitesPage);

    expect(await screen.findByText('new@example.com')).toBeInTheDocument();
    expect(screen.getAllByText('sent').length).toBeGreaterThan(0);

    await user.type(screen.getByLabelText('Email address'), 'second@example.com');
    await user.click(screen.getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByText('second@example.com')).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Invite sent to second@example.com.',
    );

    await user.click(screen.getByRole('button', { name: 'Resend invite for new@example.com' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/admin/invites/inv-1/resend',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    await user.click(screen.getByRole('button', { name: 'Revoke invite for new@example.com' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Revoke invite' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/admin/invites/inv-1',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
    await expectNoViolations(container);
  });
});
