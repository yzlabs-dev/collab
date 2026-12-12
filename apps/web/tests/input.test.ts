import Input from '$lib/components/ui/Input.svelte';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

describe('Input', () => {
  it('associates its label and error text', async () => {
    const user = userEvent.setup();
    render(Input, { props: { label: 'Email', error: 'Email is required' } });

    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Email is required');

    await user.type(input, 'ada@example.com');
    expect(input).toHaveValue('ada@example.com');
  });

  it('has no axe violations', async () => {
    const { container } = render(Input, { props: { label: 'Email', error: 'Required' } });
    await expectNoViolations(container);
  });
});
