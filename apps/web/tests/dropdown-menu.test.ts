import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

describe('DropdownMenu', () => {
  it('opens with the keyboard and selects with arrows and Enter', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(DropdownMenu, {
      props: {
        label: 'Actions',
        items: [
          { label: 'Rename', onSelect },
          { label: 'Delete', disabled: true },
        ],
      },
    });

    screen.getByRole('button', { name: 'Actions' }).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu', { hidden: true });
    await waitFor(() => expect(screen.getByRole('menu', { hidden: true })).toBeInTheDocument());
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');

    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('has no axe violations when open', async () => {
    const user = userEvent.setup();
    render(DropdownMenu, { props: { label: 'Actions', items: [{ label: 'Rename' }] } });
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const menu = await screen.findByRole('menu', { hidden: true });
    await expectNoViolations(menu);
  });
});
