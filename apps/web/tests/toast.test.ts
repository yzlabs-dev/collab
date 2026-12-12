import Toast from '$lib/components/ui/Toast.svelte';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

describe('Toast', () => {
  it('is a polite live region', () => {
    render(Toast, { props: { message: 'Saved', tone: 'success' } });

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Saved');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-atomic', 'true');
  });

  it('has no axe violations', async () => {
    const { container } = render(Toast, { props: { message: 'Saved' } });
    await expectNoViolations(container);
  });
});
