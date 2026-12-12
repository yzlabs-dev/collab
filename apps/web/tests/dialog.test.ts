import Dialog from '$lib/components/ui/Dialog.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';
import { snippet } from './snippet';

const props = {
  title: 'Rename project',
  description: 'Choose a new name.',
  trigger: snippet('Open'),
  children: snippet('<p>Body</p>'),
};

describe('Dialog', () => {
  it('opens, traps focus and closes on Escape', async () => {
    const user = userEvent.setup();
    render(Dialog, { props });

    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
  });

  it('has no axe violations', async () => {
    const user = userEvent.setup();
    render(Dialog, { props });
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await screen.findByRole('dialog');
    await expectNoViolations(document.body);
  });
});
