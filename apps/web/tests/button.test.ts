import Button from '$lib/components/ui/Button.svelte';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';
import { snippet } from './snippet';

describe('Button', () => {
  it('activates on click and forwards attributes', async () => {
    const user = userEvent.setup();
    const onclick = vi.fn();
    render(Button, {
      props: { onclick, class: 'extra', children: snippet('Save') },
    });

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveClass('extra');
    await user.click(button);
    expect(onclick).toHaveBeenCalledOnce();
  });

  it('blocks activation while disabled or loading', async () => {
    const user = userEvent.setup();
    const onclick = vi.fn();
    const { rerender } = render(Button, {
      props: { onclick, disabled: true, children: snippet('Save') },
    });

    await user.click(screen.getByRole('button'));
    expect(onclick).not.toHaveBeenCalled();
    expect(screen.getByRole('button')).toBeDisabled();

    await rerender({ loading: true, disabled: false, onclick, children: snippet('Save') });
    const loading = screen.getByRole('button');
    expect(loading).toBeDisabled();
    expect(loading).toHaveAttribute('aria-busy', 'true');
  });

  it('has no axe violations', async () => {
    const { container } = render(Button, { props: { children: snippet('Save') } });
    await expectNoViolations(container);
  });
});
