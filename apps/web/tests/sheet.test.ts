import Sheet from '$lib/components/ui/Sheet.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';
import { snippet } from './snippet';

const props = {
  title: 'Filters',
  trigger: snippet('Filters'),
  children: snippet('<p>Filter options</p>'),
};

describe('Sheet', () => {
  it('opens as a dialog and closes on Escape', async () => {
    const user = userEvent.setup();
    render(Sheet, { props });

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const sheet = await screen.findByRole('dialog');
    expect(sheet).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('has no axe violations', async () => {
    const user = userEvent.setup();
    render(Sheet, { props });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await screen.findByRole('dialog');
    await expectNoViolations(document.body);
  });
});
