import SettingsNotificationsPage from '../src/routes/(app)/settings/notifications/+page.svelte';
import { defaultPrefs, NOTIFICATION_TYPES } from '@collab/shared';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const push = vi.hoisted(() => ({
  state: 'unsupported' as string,
  subscribe: vi.fn(async () => 'subscribed'),
}));

vi.mock('$lib/push/subscribe', () => ({
  getPushState: vi.fn(async () => push.state),
  subscribeToPush: push.subscribe,
  unsubscribeFromPush: vi.fn(async () => 'default'),
  isIosNonStandalone: vi.fn(() => false),
  pushSupported: vi.fn(() => true),
}));

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  push.state = 'unsupported';
  push.subscribe.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/notification-preferences')) {
        return json({
          items: NOTIFICATION_TYPES.map((type) => ({ type, ...defaultPrefs[type] })),
          mutedProjectIds: [],
        });
      }
      if (url.includes('/push/subscriptions')) return json([]);
      if (url.includes('/projects')) return json([]);
      return json({ items: [], nextCursor: null });
    }),
  );
});

describe('notification settings', () => {
  it('explains the unsupported push state', async () => {
    const { container } = render(SettingsNotificationsPage);
    expect(
      await screen.findByText(/Push notifications are not supported in this browser/),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Notifications by type' })).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it('explains the denied state instead of asking again', async () => {
    push.state = 'denied';
    render(SettingsNotificationsPage);
    expect(await screen.findByText('Notifications are blocked for this site.')).toBeInTheDocument();
    expect(screen.getByText(/Allow notifications in your browser’s site settings/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Enable push on this device' }),
    ).not.toBeInTheDocument();
  });

  it('requests permission only when Enable is clicked', async () => {
    push.state = 'default';
    const user = userEvent.setup();
    render(SettingsNotificationsPage);

    const enable = await screen.findByRole('button', { name: 'Enable push on this device' });
    expect(push.subscribe).not.toHaveBeenCalled();

    await user.click(enable);
    expect(push.subscribe).toHaveBeenCalledOnce();
    expect(
      await screen.findByText('Push notifications are enabled on this device.'),
    ).toBeInTheDocument();
  });
});
