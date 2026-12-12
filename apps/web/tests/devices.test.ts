import DevicesPage from '../src/routes/(app)/settings/devices/+page.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const sessions = [
  {
    id: 'session-current',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120 Safari/537.36',
    country: 'US',
    lastUsedAt: Date.UTC(2026, 0, 2, 12),
    createdAt: Date.UTC(2026, 0, 1),
    current: true,
    deviceLabel: 'Chrome on macOS',
  },
  {
    id: 'session-other',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile Safari/604.1',
    country: 'DE',
    lastUsedAt: Date.UTC(2026, 0, 2, 10),
    createdAt: Date.UTC(2026, 0, 1),
    current: false,
    deviceLabel: 'Safari on iOS',
  },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('devices page', () => {
  it('lists sessions, marks the current device and revokes another one', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/me/sessions') && (init?.method ?? 'GET') === 'GET') {
        return json(sessions);
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    const { container } = render(DevicesPage);

    expect(await screen.findByText('Chrome on macOS')).toBeInTheDocument();
    expect(screen.getByText('Safari on iOS')).toBeInTheDocument();
    expect(screen.getByText('This device')).toBeInTheDocument();
    expect(screen.getByText(/US · Last used/)).toBeInTheDocument();

    const signOutButtons = screen.getAllByRole('button', { name: 'Sign out' });
    expect(signOutButtons).toHaveLength(1);
    await user.click(signOutButtons[0]!);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/me/sessions/session-other',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
    expect(await screen.findByText('That device was signed out.')).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it('requires confirmation before signing out other devices', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/me/sessions') && (init?.method ?? 'GET') === 'GET') {
        return json(sessions);
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    render(DevicesPage);
    await screen.findByText('Chrome on macOS');

    await user.click(screen.getByRole('button', { name: 'Sign out everywhere else' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/v1/me/sessions/revoke-others',
      expect.anything(),
    );

    await user.click(screen.getByRole('button', { name: 'Sign out other devices' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/me/sessions/revoke-others',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});
