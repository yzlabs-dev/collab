import Textarea from '$lib/components/ui/Textarea.svelte';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

describe('Textarea', () => {
  it('associates its label and accepts typing', async () => {
    const user = userEvent.setup();
    render(Textarea, { props: { label: 'Notes' } });

    const textarea = screen.getByLabelText('Notes');
    await user.type(textarea, 'Hello');
    expect(textarea).toHaveValue('Hello');
  });

  it('has no axe violations', async () => {
    const { container } = render(Textarea, { props: { label: 'Notes' } });
    await expectNoViolations(container);
  });
});
