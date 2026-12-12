import PreferenceMatrix from '$lib/features/notifications/PreferenceMatrix.svelte';
import { defaultPrefs, NOTIFICATION_TYPES } from '@collab/shared';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const items = NOTIFICATION_TYPES.map((type) => ({ type, ...defaultPrefs[type] }));

describe('PreferenceMatrix', () => {
  it('groups types and shows email only for critical types', () => {
    render(PreferenceMatrix, { props: { items, onchange: vi.fn() } });

    for (const group of ['Chat', 'Tasks', 'Calendar', 'Reminders', 'Admin']) {
      expect(screen.getByRole('heading', { name: group })).toBeInTheDocument();
    }

    expect(
      screen.getByRole('switch', { name: 'Mentions email notifications' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('switch', { name: 'Direct messages email notifications' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Mentions in-app notifications' })).toBeChecked();
  });

  it('reports toggles with the type and channel and is axe clean', async () => {
    const onchange = vi.fn();
    const user = userEvent.setup();
    const { container } = render(PreferenceMatrix, { props: { items, onchange } });

    const push = screen.getByRole('switch', { name: 'Mentions push notifications' });
    await user.click(push);

    expect(onchange).toHaveBeenCalledWith('mention', 'push', false);
    await expectNoViolations(container);
  });
});
