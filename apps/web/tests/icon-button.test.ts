import IconButton from '$lib/components/ui/IconButton.svelte';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';
import { snippet } from './snippet';

describe('IconButton', () => {
  it('exposes its label and activates on click', async () => {
    const user = userEvent.setup();
    const onclick = vi.fn();
    render(IconButton, {
      props: { label: 'Notifications', onclick, children: snippet('<span>bell</span>') },
    });

    const button = screen.getByRole('button', { name: 'Notifications' });
    await user.click(button);
    expect(onclick).toHaveBeenCalledOnce();
  });

  it('has no axe violations', async () => {
    const { container } = render(IconButton, {
      props: { label: 'Notifications', children: snippet('<span>bell</span>') },
    });
    await expectNoViolations(container);
  });
});
